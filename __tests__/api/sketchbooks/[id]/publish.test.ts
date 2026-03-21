import { describe, it, expect, vi, beforeEach } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";
import type { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";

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
import { POST } from "@/app/api/sketchbooks/[id]/publish/route";

const mockGetValidEtsyToken = vi.mocked(getValidEtsyToken);

const mockAuth = vi.mocked(auth);
const mockPrisma = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

// A fully valid publish request body
const validBody = {
  price: 25.99,
  shippingProfileId: 12345,
  quantity: 1,
  taxonomyId: 2078,
  whoMade: "i_did" as const,
  whenMade: "made_to_order" as const,
};

function makeRequest(sketchbookId: string, body: unknown) {
  return new NextRequest(
    `http://localhost/api/sketchbooks/${sketchbookId}/publish`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }
  );
}

function makeParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

// A user with a connected Etsy account and a shop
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
      throw new EtsyNotConnectedError("Etsy account not connected. Please sign in with Etsy.");
    }
    return user.etsyAccessToken as string;
  });
});

describe("POST /api/sketchbooks/[id]/publish", () => {
  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null as any);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 401 when session has no email", async () => {
    mockAuth.mockResolvedValue({ user: {} } as any);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(401);
  });

  it("returns 404 when user not found in DB", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/user not found/i);
  });

  it("returns 403 when user has no Etsy shop", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({
      ...connectedUser,
      etsyShopId: null,
    } as any);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/etsy shop/i);
  });

  it("returns 403 when user has no Etsy access token", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({
      ...connectedUser,
      etsyAccessToken: null,
      etsyRefreshToken: null,
    } as any);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/etsy/i);
  });

  it("returns 404 when sketchbook not found or not owned by user", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(null);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/sketchbook not found/i);
  });

  // IDOR / Broken Access Control (OWASP A01)
  // User A must not be able to publish User B's sketchbook even if they know or guess the ID.
  it("prevents IDOR: User A cannot publish User B's sketchbook by guessing the ID", async () => {
    // User A is authenticated
    const userA = { id: "user-a", email: "user-a@example.com", etsyAccessToken: "token-a", etsyRefreshToken: "refresh-a", etsyShopId: "shop-a" };
    mockAuth.mockResolvedValue({ user: { email: userA.email } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(userA as any);

    // findFirst returns null because sketchbook "sb-user-b" belongs to user-b, not user-a
    mockPrisma.sketchbook.findFirst.mockResolvedValue(null);

    const res = await POST(makeRequest("sb-user-b", validBody), makeParams("sb-user-b"));

    // Must be blocked — 404 (ownership enforced at DB query level, no existence leak)
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/sketchbook not found/i);

    // Confirm the DB query included the authenticated user's ID as an ownership filter
    expect(mockPrisma.sketchbook.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: "sb-user-b", userId: userA.id }) })
    );

    // Confirm Etsy was never called — no listing created on behalf of User B
    expect(mockPrisma.etsyListing.create).not.toHaveBeenCalled();
  });

  // --- price validation ---
  it("returns 400 when price is missing", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const { price: _, ...noPrice } = validBody;
    const res = await POST(makeRequest("sb-1", noPrice), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/price/i);
  });

  it("returns 400 when price is zero", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, price: 0 }), makeParams("sb-1"));
    expect(res.status).toBe(400);
  });

  it("returns 400 when price is negative", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, price: -5 }), makeParams("sb-1"));
    expect(res.status).toBe(400);
  });

  it("returns 400 when price is a string", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, price: "10" }), makeParams("sb-1"));
    expect(res.status).toBe(400);
  });

  // --- shippingProfileId validation ---
  it("returns 400 when shippingProfileId is missing", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const { shippingProfileId: _, ...noSPI } = validBody;
    const res = await POST(makeRequest("sb-1", noSPI), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/shippingProfileId/i);
  });

  it("returns 400 when shippingProfileId is zero", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, shippingProfileId: 0 }), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/shippingProfileId/i);
  });

  it("returns 400 when shippingProfileId is a string", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, shippingProfileId: "99" }), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/shippingProfileId/i);
  });

  it("returns 400 when shippingProfileId is a float", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, shippingProfileId: 99.5 }), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/shippingProfileId/i);
  });

  // --- quantity validation ---
  it("returns 400 when quantity is missing", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const { quantity: _, ...noQty } = validBody;
    const res = await POST(makeRequest("sb-1", noQty), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/quantity/i);
  });

  it("returns 400 when quantity is zero", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, quantity: 0 }), makeParams("sb-1"));
    expect(res.status).toBe(400);
  });

  it("returns 400 when quantity exceeds 999", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, quantity: 1000 }), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/999/);
  });

  it("returns 400 when quantity is a float", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, quantity: 1.5 }), makeParams("sb-1"));
    expect(res.status).toBe(400);
  });

  // --- taxonomyId validation ---
  it("returns 400 when taxonomyId is missing", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const { taxonomyId: _, ...noTax } = validBody;
    const res = await POST(makeRequest("sb-1", noTax), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/taxonomyId/i);
  });

  // --- whoMade validation ---
  it("returns 400 when whoMade is missing", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const { whoMade: _, ...noWhoMade } = validBody;
    const res = await POST(makeRequest("sb-1", noWhoMade), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/whoMade/i);
  });

  it("returns 400 when whoMade is an invalid value", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, whoMade: "robot" }), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/whoMade/i);
  });

  // --- whenMade validation ---
  it("returns 400 when whenMade is missing", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const { whenMade: _, ...noWhenMade } = validBody;
    const res = await POST(makeRequest("sb-1", noWhenMade), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/whenMade/i);
  });

  it("returns 400 when whenMade is an invalid value", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const res = await POST(makeRequest("sb-1", { ...validBody, whenMade: "yesterday" }), makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/whenMade/i);
  });

  // --- success and Etsy flow tests ---
  it("successfully publishes listing to Etsy", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({
      id: "sb-1",
      userId: "user-1",
      title: "My Artwork",
      description: "Beautiful art",
      images: ["img1.jpg"],
    } as any);

    const pendingListing = { id: "listing-1", status: "pending" };
    mockPrisma.etsyListing.create.mockResolvedValue(pendingListing as any);

    const publishedListing = { id: "listing-1", status: "published", etsyListingId: "etsy-999" };
    mockPrisma.etsyListing.update.mockResolvedValue(publishedListing as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ listing_id: 999 }),
    });
    vi.stubGlobal("fetch", mockFetch);
    process.env.ETSY_CLIENT_ID = "test-client-id";

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("published");

    // Verify listing create uses stored shopId (no separate shop fetch)
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      `https://openapi.etsy.com/v3/application/shops/${connectedUser.etsyShopId}/listings`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer token-abc",
        }),
      })
    );

    // Verify Etsy Money object price format and user-provided metadata
    const listingCallBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(listingCallBody.price).toEqual({ amount: 2599, divisor: 100, currency_code: "USD" });
    expect(listingCallBody.taxonomy_id).toBe(validBody.taxonomyId);
    expect(listingCallBody.who_made).toBe(validBody.whoMade);
    expect(listingCallBody.when_made).toBe(validBody.whenMade);
    expect(listingCallBody.state).toBe("active");

    // Verify DB update to published
    expect(mockPrisma.etsyListing.update).toHaveBeenCalledWith({
      where: { id: "listing-1" },
      data: expect.objectContaining({
        etsyListingId: "999",
        status: "published",
        publishedAt: expect.any(Date),
      }),
    });
  });

  it("marks listing as failed when Etsy listing creation returns non-ok response", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const pendingListing = { id: "listing-1", status: "pending" };
    mockPrisma.etsyListing.create.mockResolvedValue(pendingListing as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);

    expect(mockPrisma.etsyListing.update).toHaveBeenCalledWith({
      where: { id: "listing-1" },
      data: { status: "failed" },
    });
  });

  it("marks listing as failed when Etsy listing creation fails with error_description", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const pendingListing = { id: "listing-1", status: "pending" };
    mockPrisma.etsyListing.create.mockResolvedValue(pendingListing as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error_description: "Invalid listing data" }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("Failed to create Etsy listing. Please try again or check your Etsy shop settings.");
  });

  it("creates pending listing before calling Etsy API", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    vi.stubGlobal("fetch", mockFetch);

    await POST(makeRequest("sb-1", { ...validBody, price: 15 }), makeParams("sb-1"));

    expect(mockPrisma.etsyListing.create).toHaveBeenCalledWith({
      data: {
        sketchbookId: "sb-1",
        status: "pending",
        price: 15,
      },
    });
  });

  it("returns 502 with generic message when Etsy listing creation fails with no error_description", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("Failed to create Etsy listing. Please try again or check your Etsy shop settings.");
  });

  it("returns 502 with 'Unknown error' when catch receives a non-Error value", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue("unexpected string throw"));

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("Unknown error");
  });

  it("returns 502 when Etsy returns 401 (unauthorized token) during listing create", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) }));

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);
    expect(mockPrisma.etsyListing.update).toHaveBeenCalledWith({ where: { id: "listing-1" }, data: { status: "failed" } });
  });

  it("returns 502 when Etsy returns 403 (forbidden/wrong scopes) during listing create", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ error_description: "Insufficient permissions" }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("Failed to create Etsy listing. Please try again or check your Etsy shop settings.");
  });

  it("returns 502 when Etsy returns 422 (unprocessable entity) during listing create", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({ error_description: "Missing required field: taxonomy_id" }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("Failed to create Etsy listing. Please try again or check your Etsy shop settings.");
  });

  it("returns 502 when Etsy returns 500 (internal server error) during listing create", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("Failed to create Etsy listing. Please try again or check your Etsy shop settings.");
  });

  it("passes shippingProfileId and quantity to Etsy API", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({
      id: "sb-1",
      userId: "user-1",
      title: "My Art",
      description: null,
      images: [],
    } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ listing_id: 100 }) });
    vi.stubGlobal("fetch", mockFetch);

    await POST(
      makeRequest("sb-1", { ...validBody, shippingProfileId: 99, quantity: 5 }),
      makeParams("sb-1")
    );

    const listingCallBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(listingCallBody.shipping_profile_id).toBe(99);
    expect(listingCallBody.quantity).toBe(5);
  });

  it("sends price as Etsy Money object with amount in cents", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({
      id: "sb-1",
      userId: "user-1",
      title: "My Art",
      description: null,
      images: [],
    } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ listing_id: 100 }) });
    vi.stubGlobal("fetch", mockFetch);

    await POST(
      makeRequest("sb-1", { ...validBody, price: 15.50 }),
      makeParams("sb-1")
    );

    const listingCallBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(listingCallBody.price).toEqual({ amount: 1550, divisor: 100, currency_code: "USD" });
  });

  it("passes user-provided taxonomyId, whoMade, whenMade to Etsy API", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({
      id: "sb-1",
      userId: "user-1",
      title: "My Art",
      description: null,
      images: [],
    } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ listing_id: 100 }) });
    vi.stubGlobal("fetch", mockFetch);

    await POST(
      makeRequest("sb-1", { ...validBody, taxonomyId: 9999, whoMade: "collective", whenMade: "1990s" }),
      makeParams("sb-1")
    );

    const listingCallBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(listingCallBody.taxonomy_id).toBe(9999);
    expect(listingCallBody.who_made).toBe("collective");
    expect(listingCallBody.when_made).toBe("1990s");
  });
});
