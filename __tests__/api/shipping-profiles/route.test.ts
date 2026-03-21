import { describe, it, expect, vi, beforeEach } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";
import type { PrismaClient } from "@prisma/client";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockDeep<PrismaClient>(),
}));

vi.mock("@/lib/etsy-client", () => ({
  getValidEtsyToken: vi.fn(),
  EtsyNotConnectedError: class EtsyNotConnectedError extends Error {
    constructor(message: string) { super(message); this.name = "EtsyNotConnectedError"; }
  },
  EtsyTokenExpiredError: class EtsyTokenExpiredError extends Error {
    constructor(message: string) { super(message); this.name = "EtsyTokenExpiredError"; }
  },
}));

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getValidEtsyToken, EtsyNotConnectedError } from "@/lib/etsy-client";
import { GET } from "@/app/api/shipping-profiles/route";

const mockAuth = vi.mocked(auth);
const mockGetValidEtsyToken = vi.mocked(getValidEtsyToken);
const mockPrisma = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

const connectedUser = {
  id: "user-1",
  email: "test@example.com",
  etsyAccessToken: "token-abc",
  etsyRefreshToken: "refresh-abc",
  etsyShopId: "shop-123",
};

beforeEach(() => {
  mockReset(mockPrisma);
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  mockGetValidEtsyToken.mockImplementation(async (user: any) => {
    if (!user?.etsyAccessToken || !user?.etsyRefreshToken) {
      throw new EtsyNotConnectedError("Etsy account not connected.");
    }
    return user.etsyAccessToken as string;
  });
});

describe("GET /api/shipping-profiles", () => {
  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null as any);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 401 when session has no email", async () => {
    mockAuth.mockResolvedValue({ user: {} } as any);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 404 when user not found in DB", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(404);
  });

  it("returns 403 when user has no Etsy shop", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ ...connectedUser, etsyShopId: null } as any);
    const res = await GET();
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/etsy shop/i);
  });

  it("returns 403 when user has no Etsy access token", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ ...connectedUser, etsyAccessToken: null, etsyRefreshToken: null } as any);
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("returns shipping profiles list", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        results: [
          {
            shipping_profile_id: 12345,
            title: "Standard Shipping",
            primary_cost: { amount: 500, divisor: 100, currency_code: "USD" },
          },
          {
            shipping_profile_id: 67890,
            title: "Express Shipping",
            primary_cost: { amount: 1500, divisor: 100, currency_code: "USD" },
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", mockFetch);
    process.env.ETSY_CLIENT_ID = "test-client-id";

    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.profiles).toHaveLength(2);
    expect(body.profiles[0]).toEqual({ id: 12345, title: "Standard Shipping", primaryCost: "$5.00" });
    expect(body.profiles[1]).toEqual({ id: 67890, title: "Express Shipping", primaryCost: "$15.00" });

    expect(mockFetch).toHaveBeenCalledWith(
      `https://openapi.etsy.com/v3/application/shops/${connectedUser.etsyShopId}/shipping-profiles`,
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer token-abc",
        }),
      })
    );
  });

  it("returns empty profiles with helpful message when no profiles exist", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ results: [] }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.profiles).toHaveLength(0);
    expect(body.message).toMatch(/no shipping profiles/i);
  });

  it("returns 502 when Etsy API fails", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
    vi.stubGlobal("fetch", mockFetch);

    const res = await GET();
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toMatch(/failed to fetch/i);
  });
});
