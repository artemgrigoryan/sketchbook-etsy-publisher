import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";
import type { PrismaClient } from "@prisma/client";

// Must be set before module import — lib/auth.ts throws at load time if missing
vi.hoisted(() => {
  process.env.NEXTAUTH_SECRET = "test-secret-value-for-vitest-tests-32ch";
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockDeep<PrismaClient>(),
}));

// Mock NextAuth to avoid full initialization
vi.mock("next-auth", () => ({
  default: (config: unknown) => ({ handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn(), config }),
}));

import { prisma } from "@/lib/prisma";
import { authConfig } from "@/lib/auth";

const mockPrisma = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

beforeEach(() => {
  mockReset(mockPrisma);
  process.env.TOKEN_ENCRYPTION_KEY = "a".repeat(64);
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TOKEN_ENCRYPTION_KEY;
});

describe("authConfig", () => {
  describe("providers", () => {
    it("configures Etsy as the only provider", () => {
      expect(authConfig.providers).toHaveLength(1);
      const provider = authConfig.providers[0] as Record<string, unknown>;
      expect(provider.id).toBe("etsy");
      expect(provider.name).toBe("Etsy");
    });

    it("includes PKCE and state checks", () => {
      const provider = authConfig.providers[0] as Record<string, unknown>;
      const checks = provider.checks as string[];
      expect(checks).toContain("pkce");
      expect(checks).toContain("state");
    });

    it("requests correct Etsy scopes", () => {
      const provider = authConfig.providers[0] as Record<string, unknown>;
      const authorization = provider.authorization as Record<string, unknown>;
      const params = authorization.params as Record<string, unknown>;
      expect(params.scope).toBe("listings_r listings_w shops_r shops_w");
    });

    it("uses the Etsy token endpoint", () => {
      const provider = authConfig.providers[0] as Record<string, unknown>;
      expect(provider.token).toBe("https://api.etsy.com/v3/public/oauth/token");
    });
  });

  describe("callbacks.signIn", () => {
    const signIn = authConfig.callbacks!.signIn!;

    it("returns false when user has no email", async () => {
      const result = await signIn({ user: { email: undefined }, account: null, profile: undefined, credentials: undefined, email: undefined });
      expect(result).toBe(false);
    });

    it("upserts user on sign in with all token fields", async () => {
      mockPrisma.user.upsert.mockResolvedValue({} as any);
      // Mock the shop fetch that happens during sign-in
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ results: [{ shop_id: 42 }] }),
      }));

      const result = await signIn({
        user: { email: "user@example.com", name: "Jane Doe" },
        account: {
          access_token: "access-123",
          refresh_token: "refresh-456",
          expires_at: 1700000000,
          provider: "etsy",
          type: "oauth",
          providerAccountId: "etsy-user-1",
        },
        profile: undefined,
        credentials: undefined,
        email: undefined,
      });

      expect(result).toBe(true);
      expect(mockPrisma.user.upsert).toHaveBeenCalledWith({
        where: { email: "user@example.com" },
        update: expect.objectContaining({
          name: "Jane Doe",
          // Tokens are encrypted at rest — check they are NOT stored as plaintext
          etsyAccessToken: expect.stringContaining(":"),
          etsyRefreshToken: expect.stringContaining(":"),
          etsyTokenExpiry: new Date(1700000000 * 1000),
        }),
        create: expect.objectContaining({
          email: "user@example.com",
          name: "Jane Doe",
          etsyAccessToken: expect.stringContaining(":"),
          etsyRefreshToken: expect.stringContaining(":"),
          etsyTokenExpiry: new Date(1700000000 * 1000),
        }),
      });
      // Verify tokens are NOT stored as plaintext
      const upsertCall = mockPrisma.user.upsert.mock.calls[0][0];
      expect(upsertCall.update.etsyAccessToken).not.toBe("access-123");
      expect(upsertCall.update.etsyRefreshToken).not.toBe("refresh-456");
      // Verify etsyUserId is persisted from providerAccountId
      expect(upsertCall.update.etsyUserId).toBe("etsy-user-1");
      expect(upsertCall.create.etsyUserId).toBe("etsy-user-1");
    });

    it("stores etsyUserId from providerAccountId on sign-in", async () => {
      mockPrisma.user.upsert.mockResolvedValue({} as any);
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));

      await signIn({
        user: { email: "user@example.com", name: "Jane" },
        account: { provider: "etsy", type: "oauth", providerAccountId: "98765" },
        profile: undefined,
        credentials: undefined,
        email: undefined,
      });

      const upsertCall = mockPrisma.user.upsert.mock.calls[0][0];
      expect(upsertCall.update.etsyUserId).toBe("98765");
      expect(upsertCall.create.etsyUserId).toBe("98765");
    });

    it("upserts user with null token fields when no account tokens", async () => {
      mockPrisma.user.upsert.mockResolvedValue({} as any);

      await signIn({
        user: { email: "user@example.com", name: "Jane" },
        account: { provider: "etsy", type: "oauth", providerAccountId: "1" },
        profile: undefined,
        credentials: undefined,
        email: undefined,
      });

      expect(mockPrisma.user.upsert).toHaveBeenCalledWith({
        where: { email: "user@example.com" },
        update: expect.objectContaining({
          etsyAccessToken: undefined,
          etsyRefreshToken: undefined,
          etsyTokenExpiry: null,
        }),
        create: expect.objectContaining({
          etsyAccessToken: undefined,
          etsyRefreshToken: undefined,
          etsyTokenExpiry: null,
        }),
      });
    });
  });

  describe("callbacks.jwt", () => {
    const jwt = authConfig.callbacks!.jwt!;

    it("passes through token unchanged when account present (tokens stored in DB, not JWT)", async () => {
      const token = { sub: "user-id" };
      const result = await jwt({
        token,
        account: { access_token: "acc-tok", refresh_token: "ref-tok", provider: "etsy", type: "oauth", providerAccountId: "1" },
        user: {} as any,
        profile: undefined,
        trigger: undefined as any,
        isNewUser: false,
        session: undefined,
      });

      // DAR-45: tokens are stored encrypted in DB, not duplicated in JWT
      expect(result).toEqual(token);
      expect((result as any).accessToken).toBeUndefined();
      expect((result as any).refreshToken).toBeUndefined();
    });

    it("passes through existing token when no account", async () => {
      const token = { sub: "user-id", someField: "value" };
      const result = await jwt({
        token,
        account: null,
        user: {} as any,
        profile: undefined,
        trigger: undefined as any,
        isNewUser: false,
        session: undefined,
      });

      expect(result).toEqual(token);
    });
  });

  describe("callbacks.session", () => {
    const session = authConfig.callbacks!.session!;

    it("attaches userId to session when user found", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: "db-user-123", email: "user@example.com" } as any);

      const baseSession = { user: { email: "user@example.com" }, expires: "2030-01-01" };
      const result = await session({ session: baseSession as any, token: {} as any, newSession: undefined, trigger: "update" });

      expect((result as any).userId).toBe("db-user-123");
    });

    it("returns session unchanged when no email in session", async () => {
      const baseSession = { user: {}, expires: "2030-01-01" };
      const result = await session({ session: baseSession as any, token: {} as any, newSession: undefined, trigger: "update" });

      expect((result as any).userId).toBeUndefined();
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    });

    it("returns session without userId when user not found in DB", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      const baseSession = { user: { email: "unknown@example.com" }, expires: "2030-01-01" };
      const result = await session({ session: baseSession as any, token: {} as any, newSession: undefined, trigger: "update" });

      expect((result as any).userId).toBeUndefined();
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({ where: { email: "unknown@example.com" } });
    });
  });

  describe("etsyProvider.userinfo.request", () => {
    it("fetches user info with correct auth headers and returns json", async () => {
      const provider = authConfig.providers[0] as Record<string, unknown>;
      const userinfo = provider.userinfo as Record<string, unknown>;
      const requestFn = userinfo.request as (ctx: { tokens: { access_token?: string } }) => Promise<unknown>;

      const mockFetch = vi.fn().mockResolvedValue({
        json: async () => ({ user_id: 123, login_name: "artsy" }),
      });
      vi.stubGlobal("fetch", mockFetch);
      process.env.ETSY_CLIENT_ID = "test-client-id";

      const result = await requestFn({ tokens: { access_token: "test-access-token" } });

      expect(mockFetch).toHaveBeenCalledWith(
        "https://openapi.etsy.com/v3/application/users/me",
        {
          headers: {
            Authorization: "Bearer test-access-token",
            "x-api-key": "test-client-id",
          },
        }
      );
      expect(result).toEqual({ user_id: 123, login_name: "artsy" });
    });
  });

  describe("etsyProvider.profile", () => {
    it("maps Etsy profile to user object", () => {
      const provider = authConfig.providers[0] as Record<string, unknown>;
      const profileFn = provider.profile as (p: unknown) => unknown;
      const result = profileFn({
        user_id: 123,
        login_name: "artsy_user",
        primary_email: "art@example.com",
        first_name: "Art",
        last_name: "User",
      }) as Record<string, unknown>;

      expect(result.id).toBe("123");
      expect(result.name).toBe("Art User");
      expect(result.email).toBe("art@example.com");
    });

    it("falls back to login_name when first/last name are empty", () => {
      const provider = authConfig.providers[0] as Record<string, unknown>;
      const profileFn = provider.profile as (p: unknown) => unknown;
      const result = profileFn({
        user_id: 456,
        login_name: "artist_handle",
        primary_email: "artist@example.com",
        first_name: "",
        last_name: "",
      }) as Record<string, unknown>;

      expect(result.name).toBe("artist_handle");
    });
  });
});
