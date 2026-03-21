/**
 * Integration test database utilities.
 * Uses a real PostgreSQL database (sketchbook_test).
 * Set DATABASE_URL env var before importing this module.
 */
import { PrismaClient } from "@prisma/client";

export const testDb = new PrismaClient({
  datasourceUrl:
    process.env.DATABASE_URL ??
    "postgresql://paperclip:paperclip@db:5432/sketchbook_test",
});

/** Remove all rows between tests to ensure isolation. */
export async function resetDatabase(): Promise<void> {
  // Delete in FK-safe order
  await testDb.etsyListing.deleteMany();
  await testDb.sketchbook.deleteMany();
  await testDb.user.deleteMany();
}

/** Create a test user with valid Etsy tokens. */
export async function createTestUser(overrides: Partial<{
  email: string;
  name: string;
  etsyAccessToken: string | null;
  etsyRefreshToken: string | null;
  etsyTokenExpiry: Date | null;
  etsyShopId: string | null;
}> = {}) {
  return testDb.user.create({
    data: {
      email: overrides.email ?? "tester@example.com",
      name: overrides.name ?? "Test User",
      etsyAccessToken: overrides.etsyAccessToken !== undefined
        ? overrides.etsyAccessToken
        : "access-token-valid",
      etsyRefreshToken: overrides.etsyRefreshToken !== undefined
        ? overrides.etsyRefreshToken
        : "refresh-token-valid",
      etsyTokenExpiry: overrides.etsyTokenExpiry !== undefined
        ? overrides.etsyTokenExpiry
        : new Date(Date.now() + 3600 * 1000), // 1 hour from now
      etsyShopId: overrides.etsyShopId !== undefined
        ? overrides.etsyShopId
        : "shop-123",
    },
  });
}
