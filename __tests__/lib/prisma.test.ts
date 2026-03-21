import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock @prisma/client to avoid real DB connection and constructor validation
const mockConnect = vi.fn();
const mockDisconnect = vi.fn();

class MockPrismaClient {
  $connect = mockConnect;
  $disconnect = mockDisconnect;
}

vi.mock("@prisma/client", () => ({
  PrismaClient: MockPrismaClient,
}));

describe("prisma singleton", () => {
  beforeEach(() => {
    vi.resetModules();
    const g = globalThis as unknown as { prisma?: unknown };
    delete g.prisma;
  });

  afterEach(() => {
    const g = globalThis as unknown as { prisma?: unknown };
    delete g.prisma;
  });

  it("creates a PrismaClient instance", async () => {
    const { prisma } = await import("@/lib/prisma");
    expect(prisma).toBeDefined();
    expect(typeof prisma.$connect).toBe("function");
  });

  it("reuses the same instance across imports in non-production", async () => {
    const { prisma: p1 } = await import("@/lib/prisma");
    // Second import of same module should return same singleton
    const { prisma: p2 } = await import("@/lib/prisma");
    expect(p1).toBe(p2);
  });

  it("stores instance on globalThis in non-production", async () => {
    process.env.NODE_ENV = "test";
    const { prisma } = await import("@/lib/prisma");
    const g = globalThis as unknown as { prisma?: unknown };
    expect(g.prisma).toBe(prisma);
  });

  it("reuses existing globalThis.prisma instance", async () => {
    const existingInstance = new MockPrismaClient();
    const g = globalThis as unknown as { prisma?: unknown };
    g.prisma = existingInstance;

    const { prisma } = await import("@/lib/prisma");
    expect(prisma).toBe(existingInstance);
  });
});
