import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";
import type { PrismaClient, User } from "@prisma/client";
import { encrypt } from "@/lib/encrypt";

vi.mock("@/lib/prisma", () => ({
  prisma: mockDeep<PrismaClient>(),
}));

import { prisma } from "@/lib/prisma";
import {
  refreshEtsyToken,
  getValidEtsyToken,
  EtsyNotConnectedError,
  EtsyTokenExpiredError,
  EtsyTokenRevokedError,
} from "@/lib/etsy-client";

const mockPrisma = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

// Test encryption key: 64 hex chars = 32 bytes
const TEST_KEY = "a".repeat(64);

function makeUser(overrides: Partial<User> = {}): User {
  const accessToken = overrides.etsyAccessToken !== undefined
    ? overrides.etsyAccessToken
    : encrypt("access-token"); // store encrypted
  const refreshToken = overrides.etsyRefreshToken !== undefined
    ? overrides.etsyRefreshToken
    : encrypt("refresh-token"); // store encrypted

  return {
    id: "user-1",
    email: "user@example.com",
    name: "Test User",
    etsyAccessToken: accessToken,
    etsyRefreshToken: refreshToken,
    etsyTokenExpiry: new Date(Date.now() + 60 * 60 * 1000), // 1 hour from now
    etsyShopId: "shop-123",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

beforeEach(() => {
  mockReset(mockPrisma);
  process.env.ETSY_CLIENT_ID = "test-client-id";
  process.env.TOKEN_ENCRYPTION_KEY = TEST_KEY;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TOKEN_ENCRYPTION_KEY;
});

describe("refreshEtsyToken", () => {
  it("calls Etsy token endpoint, stores encrypted tokens, and returns new access token", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "new-access-token",
        refresh_token: "new-refresh-token",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    });
    vi.stubGlobal("fetch", mockFetch);
    mockPrisma.user.update.mockResolvedValue({} as User);

    const token = await refreshEtsyToken("user-1", "old-refresh-token");

    expect(token).toBe("new-access-token");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.etsy.com/v3/public/oauth/token",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      })
    );
    // Verify DB updated with ENCRYPTED tokens (not plaintext)
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: expect.objectContaining({
        etsyAccessToken: expect.stringContaining(":"), // encrypted format: iv:tag:ciphertext
        etsyRefreshToken: expect.stringContaining(":"),
        etsyTokenExpiry: expect.any(Date),
      }),
    });
    // Verify the stored values are NOT the plaintext tokens
    const updateCall = mockPrisma.user.update.mock.calls[0][0].data;
    expect(updateCall.etsyAccessToken).not.toBe("new-access-token");
    expect(updateCall.etsyRefreshToken).not.toBe("new-refresh-token");
  });

  it("throws EtsyTokenRevokedError when Etsy returns non-ok response (revoked/expired refresh token)", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: "invalid_grant" }),
    });
    vi.stubGlobal("fetch", mockFetch);

    await expect(refreshEtsyToken("user-1", "expired-refresh")).rejects.toThrow(EtsyTokenRevokedError);
  });
});

describe("getValidEtsyToken", () => {
  it("decrypts and returns existing access token when not near expiry", async () => {
    const user = makeUser({
      etsyTokenExpiry: new Date(Date.now() + 30 * 60 * 1000), // 30 min from now
    });

    const token = await getValidEtsyToken(user);

    expect(token).toBe("access-token"); // decrypted value
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it("refreshes token when expiry is within 5 minutes", async () => {
    const expiry = new Date(Date.now() + 4 * 60 * 1000); // 4 min from now
    const user = makeUser({ etsyTokenExpiry: expiry });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "refreshed-token",
        refresh_token: "new-refresh",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    });
    vi.stubGlobal("fetch", mockFetch);
    // Re-read from DB still shows stale expiry → proceed with refresh
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({
      etsyAccessToken: user.etsyAccessToken,
      etsyRefreshToken: user.etsyRefreshToken,
      etsyTokenExpiry: expiry,
    } as User);
    mockPrisma.user.update.mockResolvedValue({} as User);

    const token = await getValidEtsyToken(user);

    expect(token).toBe("refreshed-token");
    expect(mockPrisma.user.update).toHaveBeenCalled();
  });

  it("refreshes token when expiry is in the past", async () => {
    const expiry = new Date(Date.now() - 1000); // expired 1 second ago
    const user = makeUser({ etsyTokenExpiry: expiry });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "refreshed-token",
        refresh_token: "new-refresh",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    });
    vi.stubGlobal("fetch", mockFetch);
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({
      etsyAccessToken: user.etsyAccessToken,
      etsyRefreshToken: user.etsyRefreshToken,
      etsyTokenExpiry: expiry,
    } as User);
    mockPrisma.user.update.mockResolvedValue({} as User);

    const token = await getValidEtsyToken(user);

    expect(token).toBe("refreshed-token");
  });

  it("refreshes token when etsyTokenExpiry is null", async () => {
    const user = makeUser({ etsyTokenExpiry: null });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "refreshed-token",
        refresh_token: "new-refresh",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    });
    vi.stubGlobal("fetch", mockFetch);
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({
      etsyAccessToken: user.etsyAccessToken,
      etsyRefreshToken: user.etsyRefreshToken,
      etsyTokenExpiry: null,
    } as User);
    mockPrisma.user.update.mockResolvedValue({} as User);

    const token = await getValidEtsyToken(user);

    expect(token).toBe("refreshed-token");
  });

  it("uses already-refreshed token when concurrent request beat us to the refresh", async () => {
    // Both requests see an expired token in the passed-in User object.
    // But by the time we re-read from DB, the token has been refreshed.
    const staleExpiry = new Date(Date.now() - 1000); // expired 1s ago (what we saw originally)
    const freshExpiry = new Date(Date.now() + 3600 * 1000); // 1h from now (concurrent refresh updated it)

    const user = makeUser({ etsyTokenExpiry: staleExpiry });
    const newAccessToken = encrypt("concurrent-refreshed-token");

    // DB re-read returns the already-refreshed token
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({
      etsyAccessToken: newAccessToken,
      etsyRefreshToken: encrypt("new-refresh-token"),
      etsyTokenExpiry: freshExpiry,
    } as User);

    const mockFetch = vi.fn();
    vi.stubGlobal("fetch", mockFetch);

    const token = await getValidEtsyToken(user);

    // Must return the already-refreshed token without calling Etsy API
    expect(token).toBe("concurrent-refreshed-token");
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it("throws EtsyNotConnectedError when no access token", async () => {
    const user = makeUser({ etsyAccessToken: null });

    await expect(getValidEtsyToken(user)).rejects.toThrow(EtsyNotConnectedError);
  });

  it("throws EtsyNotConnectedError when no refresh token", async () => {
    const user = makeUser({ etsyRefreshToken: null });

    await expect(getValidEtsyToken(user)).rejects.toThrow(EtsyNotConnectedError);
  });

  it("propagates EtsyTokenRevokedError when refresh fails (revoked/expired refresh token)", async () => {
    const expiry = new Date(Date.now() - 1000); // expired
    const user = makeUser({ etsyTokenExpiry: expiry });

    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({
      etsyAccessToken: user.etsyAccessToken,
      etsyRefreshToken: user.etsyRefreshToken,
      etsyTokenExpiry: expiry,
    } as User);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: "invalid_grant" }),
    });
    vi.stubGlobal("fetch", mockFetch);

    await expect(getValidEtsyToken(user)).rejects.toThrow(EtsyTokenRevokedError);
  });
});
