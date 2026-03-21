import { describe, it, expect, vi, beforeEach } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";
import type { PrismaClient } from "@prisma/client";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockDeep<PrismaClient>(),
}));

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DELETE } from "@/app/api/auth/etsy/route";

const mockAuth = vi.mocked(auth);
const mockPrisma = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

beforeEach(() => {
  mockReset(mockPrisma);
  vi.clearAllMocks();
});

describe("DELETE /api/auth/etsy", () => {
  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null as any);

    const res = await DELETE();
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 401 when session has no email", async () => {
    mockAuth.mockResolvedValue({ user: {} } as any);

    const res = await DELETE();
    expect(res.status).toBe(401);
  });

  it("returns 404 when user not found in DB", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await DELETE();
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/user not found/i);
  });

  it("clears all Etsy credentials and returns 204", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-1" } as any);
    mockPrisma.user.update.mockResolvedValue({} as any);

    const res = await DELETE();
    expect(res.status).toBe(204);

    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: {
        etsyUserId: null,
        etsyAccessToken: null,
        etsyRefreshToken: null,
        etsyTokenExpiry: null,
        etsyShopId: null,
      },
    });
  });
});
