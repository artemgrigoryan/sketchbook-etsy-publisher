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
  EtsyTokenRevokedError: class EtsyTokenRevokedError extends Error {
    constructor(message: string) { super(message); this.name = "EtsyTokenRevokedError"; }
  },
}));

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getValidEtsyToken, EtsyNotConnectedError, EtsyTokenRevokedError } from "@/lib/etsy-client";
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

// Shared sketchbook fixture with no images (simplest 2-step fetch flow: draft + activate)
const sketchbookNoImages = {
  id: "sb-1",
  userId: "user-1",
  title: "My Art",
  description: null,
  images: [],
};

/**
 * Create a mock fetch that returns ok responses for the 3-step publish flow.
 * Step 1: create draft → returns listing_id
 * Step 2: upload each image → returns ok
 * Step 3: activate → returns ok
 */
function makePublishFetchMock(listingId: number = 999, imageCount: number = 0) {
  const mock = vi.fn();
  // Step 1: create draft
  mock.mockResolvedValueOnce({ ok: true, json: async () => ({ listing_id: listingId }) });
  // Step 2: one response per image
  for (let i = 0; i < imageCount; i++) {
    mock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
  }
  // Step 3: activate
  mock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
  return mock;
}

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

  it("returns 403 with ETSY_TOKEN_REVOKED code when token has been revoked", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockGetValidEtsyToken.mockRejectedValueOnce(
      new EtsyTokenRevokedError("Your Etsy connection has been revoked.")
    );

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("ETSY_TOKEN_REVOKED");
    expect(body.error).toMatch(/revoked/i);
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

  // --- 3-step publish flow tests ---

  it("successfully publishes listing to Etsy via 3-step flow (draft → images → activate)", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({
      id: "sb-1",
      userId: "user-1",
      title: "My Artwork",
      description: "Beautiful art",
      images: [{ id: "img-1", url: "img1.jpg", filename: "img1.jpg", size: 1000, mimeType: "image/jpeg", sketchbookId: "sb-1", createdAt: new Date() }],
    } as any);

    const pendingListing = { id: "listing-1", status: "pending" };
    mockPrisma.etsyListing.create.mockResolvedValue(pendingListing as any);

    const publishedListing = { id: "listing-1", status: "published", etsyListingId: "999" };
    mockPrisma.etsyListing.update.mockResolvedValue(publishedListing as any);

    // 3 calls: create draft, upload 1 image, activate
    const mockFetch = makePublishFetchMock(999, 1);
    vi.stubGlobal("fetch", mockFetch);
    process.env.ETSY_CLIENT_ID = "test-client-id";

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("published");

    expect(mockFetch).toHaveBeenCalledTimes(3);

    // Step 1: verify draft creation call
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      `https://openapi.etsy.com/v3/application/shops/${connectedUser.etsyShopId}/listings`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer token-abc",
        }),
      })
    );
    const draftCallBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(draftCallBody.state).toBe("draft");
    expect(draftCallBody.price).toEqual({ amount: 2599, divisor: 100, currency_code: "USD" });
    expect(draftCallBody.taxonomy_id).toBe(validBody.taxonomyId);
    expect(draftCallBody.who_made).toBe(validBody.whoMade);
    expect(draftCallBody.when_made).toBe(validBody.whenMade);

    // Step 2: verify image upload call
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      `https://openapi.etsy.com/v3/application/shops/${connectedUser.etsyShopId}/listings/999/images`,
      expect.objectContaining({ method: "POST" })
    );
    const imageCallBody = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(imageCallBody.image_url).toBe("img1.jpg");
    expect(imageCallBody.rank).toBe(1);

    // Step 3: verify activation call
    expect(mockFetch).toHaveBeenNthCalledWith(
      3,
      `https://openapi.etsy.com/v3/application/listings/999`,
      expect.objectContaining({ method: "PATCH" })
    );
    const activateCallBody = JSON.parse(mockFetch.mock.calls[2][1].body);
    expect(activateCallBody.state).toBe("active");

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

  it("successfully publishes listing with no images (2 fetch calls: draft + activate)", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ ...sketchbookNoImages } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = makePublishFetchMock(100, 0); // 2 calls: draft + activate
    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(201);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("successfully publishes listing with multiple images", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({
      id: "sb-1",
      userId: "user-1",
      title: "My Art",
      description: null,
      images: [
        { id: "img-1", url: "img1.jpg", filename: "img1.jpg", size: 1000, mimeType: "image/jpeg", sketchbookId: "sb-1", createdAt: new Date() },
        { id: "img-2", url: "img2.jpg", filename: "img2.jpg", size: 1000, mimeType: "image/jpeg", sketchbookId: "sb-1", createdAt: new Date() },
        { id: "img-3", url: "img3.jpg", filename: "img3.jpg", size: 1000, mimeType: "image/jpeg", sketchbookId: "sb-1", createdAt: new Date() },
      ],
    } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    // 5 calls: 1 draft + 3 images + 1 activate
    const mockFetch = makePublishFetchMock(777, 3);
    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(201);
    expect(mockFetch).toHaveBeenCalledTimes(5);

    // Verify each image upload was called with correct rank
    const imgCall1 = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(imgCall1.image_url).toBe("img1.jpg");
    expect(imgCall1.rank).toBe(1);

    const imgCall2 = JSON.parse(mockFetch.mock.calls[2][1].body);
    expect(imgCall2.image_url).toBe("img2.jpg");
    expect(imgCall2.rank).toBe(2);

    const imgCall3 = JSON.parse(mockFetch.mock.calls[3][1].body);
    expect(imgCall3.image_url).toBe("img3.jpg");
    expect(imgCall3.rank).toBe(3);
  });

  it("marks listing as failed when step 1 (draft creation) returns non-ok response", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1", userId: "user-1", title: "My Art" } as any);

    const pendingListing = { id: "listing-1", status: "pending" };
    mockPrisma.etsyListing.create.mockResolvedValue(pendingListing as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    // Only step 1 called (fails), no draft to clean up (no etsyListingId yet)
    const mockFetch = vi.fn().mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);

    expect(mockPrisma.etsyListing.update).toHaveBeenCalledWith({
      where: { id: "listing-1" },
      data: { status: "failed" },
    });
  });

  it("marks listing as failed when step 1 (draft creation) fails with error_description", async () => {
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
    expect(body.error).toMatch(/failed to create etsy draft listing/i);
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

  it("returns 502 with draft listing error message when step 1 fails with no error_description", async () => {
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
    expect(body.error).toMatch(/failed to create etsy draft listing/i);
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
    expect(body.error).toMatch(/failed to create etsy draft listing/i);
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
    expect(body.error).toMatch(/failed to create etsy draft listing/i);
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
    expect(body.error).toMatch(/failed to create etsy draft listing/i);
  });

  it("returns 502 and deletes orphaned draft when image upload fails", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({
      id: "sb-1",
      userId: "user-1",
      title: "My Art",
      description: null,
      images: [{ id: "img-1", url: "img1.jpg", filename: "img1.jpg", size: 1000, mimeType: "image/jpeg", sketchbookId: "sb-1", createdAt: new Date() }],
    } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    const mockFetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ listing_id: 999 }) }) // step 1: draft ok
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error_description: "Upload failed" }) }) // step 2: image fails
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // step 2b: delete draft

    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toMatch(/failed to upload images/i);

    // Draft deletion should have been attempted
    expect(mockFetch).toHaveBeenCalledWith(
      `https://openapi.etsy.com/v3/application/listings/999`,
      expect.objectContaining({ method: "DELETE" })
    );

    // DB listing marked as failed
    expect(mockPrisma.etsyListing.update).toHaveBeenCalledWith({
      where: { id: "listing-1" },
      data: { status: "failed" },
    });
  });

  it("returns 502 and deletes orphaned draft when activation fails", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ ...sketchbookNoImages } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1", status: "pending" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "failed" } as any);

    const mockFetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ listing_id: 888 }) }) // step 1: draft ok
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error_description: "Cannot activate" }) }) // step 3: activate fails
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // cleanup: delete draft

    vi.stubGlobal("fetch", mockFetch);

    const res = await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toMatch(/failed to activate etsy listing/i);

    // Draft deletion should have been attempted
    expect(mockFetch).toHaveBeenCalledWith(
      `https://openapi.etsy.com/v3/application/listings/888`,
      expect.objectContaining({ method: "DELETE" })
    );

    expect(mockPrisma.etsyListing.update).toHaveBeenCalledWith({
      where: { id: "listing-1" },
      data: { status: "failed" },
    });
  });

  it("passes shippingProfileId and quantity to Etsy API in draft creation", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ ...sketchbookNoImages } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = makePublishFetchMock(100, 0); // 2 calls: draft + activate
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
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ ...sketchbookNoImages } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = makePublishFetchMock(100, 0);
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
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ ...sketchbookNoImages } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = makePublishFetchMock(100, 0);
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

  it("draft creation uses state=draft (not state=active)", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ ...sketchbookNoImages } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = makePublishFetchMock(100, 0);
    vi.stubGlobal("fetch", mockFetch);

    await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));

    const draftCallBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(draftCallBody.state).toBe("draft");
  });

  it("activation call uses state=active via PATCH", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ ...sketchbookNoImages } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = makePublishFetchMock(100, 0);
    vi.stubGlobal("fetch", mockFetch);

    await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));

    // Activation is the last call
    const activateCall = mockFetch.mock.calls[mockFetch.mock.calls.length - 1];
    expect(activateCall[0]).toBe("https://openapi.etsy.com/v3/application/listings/100");
    expect(activateCall[1].method).toBe("PATCH");
    const activateBody = JSON.parse(activateCall[1].body);
    expect(activateBody.state).toBe("active");
  });

  it("uses stored shopId from user record (not separate shop fetch)", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(connectedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ ...sketchbookNoImages } as any);
    mockPrisma.etsyListing.create.mockResolvedValue({ id: "listing-1" } as any);
    mockPrisma.etsyListing.update.mockResolvedValue({ id: "listing-1", status: "published" } as any);

    const mockFetch = makePublishFetchMock(100, 0);
    vi.stubGlobal("fetch", mockFetch);

    await POST(makeRequest("sb-1", validBody), makeParams("sb-1"));

    // First call must use the stored shopId
    expect(mockFetch.mock.calls[0][0]).toContain(`/shops/${connectedUser.etsyShopId}/listings`);
  });
});
