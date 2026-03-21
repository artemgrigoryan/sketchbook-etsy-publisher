import { prisma } from "./prisma";
import { logger } from "./logger";
import type { User } from "@prisma/client";
import { encrypt, decrypt } from "./encrypt";

const ETSY_TOKEN_URL = "https://api.etsy.com/v3/public/oauth/token";
// Refresh if token expires within 5 minutes
const REFRESH_BUFFER_MS = 5 * 60 * 1000;

interface EtsyTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

/**
 * Refresh an Etsy access token using a refresh token.
 * Stores the new tokens in the DB and returns the new access token.
 * Throws if the refresh fails (e.g. refresh token expired after 90 days).
 */
export async function refreshEtsyToken(userId: string, refreshToken: string): Promise<string> {
  const log = logger.child({ userId });
  log.info("etsy.token.refresh.start");

  const res = await fetch(ETSY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: process.env.ETSY_CLIENT_ID!,
      refresh_token: refreshToken,
    }),
  });

  if (!res.ok) {
    log.error("etsy.token.refresh.failed", { status: res.status });
    // A 400 with error=invalid_grant means the refresh token was revoked or permanently expired.
    // A 401 can also indicate revocation. In both cases the user must reconnect via OAuth.
    throw new EtsyTokenRevokedError(
      "Your Etsy connection has been revoked or expired. Please reconnect your Etsy account."
    );
  }

  log.info("etsy.token.refresh.success");

  const data = (await res.json()) as EtsyTokenResponse;
  const newExpiry = new Date(Date.now() + data.expires_in * 1000);

  await prisma.user.update({
    where: { id: userId },
    data: {
      etsyAccessToken: encrypt(data.access_token),
      etsyRefreshToken: encrypt(data.refresh_token),
      etsyTokenExpiry: newExpiry,
    },
  });

  return data.access_token;
}

/**
 * Return a valid Etsy access token for the given user, refreshing if needed.
 * Throws EtsyTokenExpiredError if the refresh token is also expired.
 * Throws EtsyNotConnectedError if no token is present at all.
 *
 * Race-condition safety: Etsy refresh tokens are single-use. If two concurrent
 * requests both see an expired token (e.g. two tabs open at expiry time), the
 * second refresh call will fail because the first already consumed the refresh
 * token. To prevent this, we re-read the token from DB immediately before
 * calling the Etsy refresh API. If a concurrent request already refreshed the
 * token, we return its result instead of calling Etsy again.
 *
 * There is still a small window between the re-read and the Etsy call — for
 * truly atomic mutual exclusion use a distributed lock. This approach eliminates
 * the common case where both requests operate on a stale cached User object.
 */
export async function getValidEtsyToken(user: User): Promise<string> {
  if (!user.etsyAccessToken || !user.etsyRefreshToken) {
    throw new EtsyNotConnectedError("Etsy account not connected. Please sign in with Etsy.");
  }

  const needsRefresh =
    !user.etsyTokenExpiry ||
    user.etsyTokenExpiry.getTime() - Date.now() < REFRESH_BUFFER_MS;

  if (!needsRefresh) {
    return decrypt(user.etsyAccessToken);
  }

  // Re-read the token from DB before refreshing. A concurrent request may have
  // already refreshed it — Etsy refresh tokens are single-use and the second
  // refresh call would return 401 and corrupt the stored token state.
  const freshUser = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: {
      etsyAccessToken: true,
      etsyRefreshToken: true,
      etsyTokenExpiry: true,
    },
  });

  const stillNeedsRefresh =
    !freshUser.etsyTokenExpiry ||
    freshUser.etsyTokenExpiry.getTime() - Date.now() < REFRESH_BUFFER_MS;

  if (!stillNeedsRefresh) {
    // A concurrent request already refreshed the token — use the new one.
    return decrypt(freshUser.etsyAccessToken!);
  }

  if (!freshUser.etsyRefreshToken) {
    throw new EtsyNotConnectedError("Etsy account not connected. Please sign in with Etsy.");
  }

  return refreshEtsyToken(user.id, decrypt(freshUser.etsyRefreshToken));
}

export class EtsyNotConnectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EtsyNotConnectedError";
  }
}

export class EtsyTokenExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EtsyTokenExpiredError";
  }
}

/**
 * Thrown when an Etsy access token has been explicitly revoked (e.g. user
 * removed the app via Etsy account settings). Unlike EtsyTokenExpiredError,
 * this cannot be resolved by refreshing — the user must reconnect via OAuth.
 *
 * The frontend should use this error to show a "Reconnect Etsy" prompt.
 */
export class EtsyTokenRevokedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EtsyTokenRevokedError";
  }
}
