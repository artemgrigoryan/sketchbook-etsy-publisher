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
    throw new EtsyTokenExpiredError("Etsy refresh token is invalid or expired. Please re-authenticate with Etsy.");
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

  return refreshEtsyToken(user.id, decrypt(user.etsyRefreshToken));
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
