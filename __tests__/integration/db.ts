/**
 * Integration test database utilities.
 * Uses a real PostgreSQL database (sketchbook_test).
 * Set DATABASE_URL and TOKEN_ENCRYPTION_KEY env vars before importing.
 *
 * IMPORTANT: This module must be imported BEFORE route handlers so that
 * globalThis.prisma is set before lib/prisma.ts is evaluated.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { encrypt } from "@/lib/encrypt";

const dbUrl =
  process.env.DATABASE_URL ??
  "postgresql://paperclip:paperclip@db:5432/sketchbook_test";

export const testDb = new PrismaClient({
  adapter: new PrismaPg({ connectionString: dbUrl }),
});

// Inject testDb as the singleton so lib/prisma.ts reuses it
(globalThis as unknown as { prisma: PrismaClient }).prisma = testDb;

/** Remove all rows between tests to ensure isolation. */
export async function resetDatabase(): Promise<void> {
  await testDb.etsyListing.deleteMany();
  await testDb.sketchbook.deleteMany();
  await testDb.user.deleteMany();
}

/** Create a test user with encrypted Etsy tokens ready for use. */
export async function createTestUser(overrides: Partial<{
  email: string;
  name: string;
  etsyAccessToken: string | null;
  etsyRefreshToken: string | null;
  etsyTokenExpiry: Date | null;
  etsyShopId: string | null;
  /** Raw (plaintext) access token — will be encrypted automatically */
  rawAccessToken: string;
  /** Raw (plaintext) refresh token — will be encrypted automatically */
  rawRefreshToken: string;
}> = {}) {
  const rawAccess = overrides.rawAccessToken ?? "access-token-valid";
  const rawRefresh = overrides.rawRefreshToken ?? "refresh-token-valid";

  // Determine the stored token values — encrypted unless explicitly null
  const storedAccess = overrides.etsyAccessToken !== undefined
    ? overrides.etsyAccessToken            // null means "no token"
    : encrypt(rawAccess);

  const storedRefresh = overrides.etsyRefreshToken !== undefined
    ? overrides.etsyRefreshToken
    : encrypt(rawRefresh);

  return testDb.user.create({
    data: {
      email: overrides.email ?? "tester@example.com",
      name: overrides.name ?? "Test User",
      etsyAccessToken: storedAccess,
      etsyRefreshToken: storedRefresh,
      etsyTokenExpiry: overrides.etsyTokenExpiry !== undefined
        ? overrides.etsyTokenExpiry
        : new Date(Date.now() + 3600 * 1000),
      etsyShopId: overrides.etsyShopId !== undefined
        ? overrides.etsyShopId
        : "shop-123",
    },
  });
}
