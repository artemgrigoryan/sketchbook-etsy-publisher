/**
 * Integration tests: full user journey against a real PostgreSQL database.
 *
 * These tests exercise the full stack:
 *   route handler -> real Prisma client -> real Postgres (sketchbook_test)
 *
 * The Etsy API is mocked via vi.stubGlobal("fetch") so we can validate
 * request shapes without a live Etsy account.
 *
 * Run with:
 *   DATABASE_URL=postgresql://paperclip:paperclip@db:5432/sketchbook_test \
 *   npx vitest run __tests__/integration/journey.test.ts
 */

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { testDb, resetDatabase, createTestUser } from "./db";

// ── Auth mock: we still mock next-auth since OAuth is external ─────────────
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

// ── NO prisma mock — we use the real DB via DATABASE_URL ──────────────────
import { auth } from "@/lib/auth";
import { GET as getSketchbooks, POST as createSketchbook } from "@/app/api/sketchbooks/route";
import { POST as publishSketchbook } from "@/app/api/sketchbooks/[id]/publish/route";

const mockAuth = vi.mocked(auth);

// ── Helpers ───────────────────────────────────────────────────────────────

function sketchbooksRequest(body: unknown) {
  return new NextRequest("http://localhost/api/sketchbooks", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

function publishRequest(sketchbookId: string, body: unknown) {
  return new NextRequest(
    `http://localhost/api/sketchbooks/${sketchbookId}/publish`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }
  );
}

function publishParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

/**
 * Build a mock fetch that handles the Etsy API calls in order:
 *   1. GET /v3/application/users/me/shops -> { results: [{ shop_id }] }
 *   2. POST /v3/application/shops/{shopId}/listings -> { listing_id }
 */
function mockEtsyPublishFetch(shopId: number, listingId: number) {
  return vi.fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ results: [{ shop_id: shopId }] }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ listing_id: listingId }),
    });
}

// ── Lifecycle ─────────────────────────────────────────────────────────────

beforeAll(async () => {
  // Verify we're pointing at the test database
  const url = process.env.DATABASE_URL ?? "postgresql://paperclip:paperclip@db:5432/sketchbook_test";
  if (!url.includes("sketchbook_test")) {
    throw new Error(`Integration tests must run against sketchbook_test, got: ${url}`);
  }
  process.env.ETSY_CLIENT_ID = "test-client-id";
});

afterAll(async () => {
  await testDb.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// ══════════════════════════════════════════════════════════════════════════
// 1. Unauthenticated requests are rejected
// ══════════════════════════════════════════════════════════════════════════

describe("unauthenticated requests", () => {
  it("GET /api/sketchbooks returns 401", async () => {
    mockAuth.mockResolvedValue(null as any);
    const res = await getSketchbooks();
    expect(res.status).toBe(401);
  });

  it("POST /api/sketchbooks returns 401", async () => {
    mockAuth.mockResolvedValue(null as any);
    const res = await createSketchbook(sketchbooksRequest({ title: "Test" }));
    expect(res.status).toBe(401);
  });

  it("POST /api/sketchbooks/[id]/publish returns 401", async () => {
    mockAuth.mockResolvedValue(null as any);
    const res = await publishSketchbook(publishRequest("sb-1", { price: 10, shippingProfileId: 99 }), publishParams("sb-1"));
    expect(res.status).toBe(401);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 2. Create sketchbook — writes real DB record
// ══════════════════════════════════════════════════════════════════════════

describe("POST /api/sketchbooks", () => {
  it("creates a sketchbook and persists it to the database", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const res = await createSketchbook(sketchbooksRequest({
      title: "My Sketchbook",
      description: "A lovely collection",
    }));

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.title).toBe("My Sketchbook");
    expect(body.description).toBe("A lovely collection");
    expect(body.userId).toBe(user.id);

    // Verify DB record exists
    const dbRecord = await testDb.sketchbook.findUnique({ where: { id: body.id } });
    expect(dbRecord).not.toBeNull();
    expect(dbRecord!.title).toBe("My Sketchbook");
    expect(dbRecord!.userId).toBe(user.id);
  });

  it("creates a sketchbook with images array", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const res = await createSketchbook(sketchbooksRequest({
      title: "Art Collection",
      images: ["https://cdn.example.com/img1.jpg", "https://cdn.example.com/img2.jpg"],
    }));

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.images).toEqual([
      "https://cdn.example.com/img1.jpg",
      "https://cdn.example.com/img2.jpg",
    ]);

    const dbRecord = await testDb.sketchbook.findUnique({ where: { id: body.id } });
    expect(dbRecord!.images).toEqual([
      "https://cdn.example.com/img1.jpg",
      "https://cdn.example.com/img2.jpg",
    ]);
  });

  it("returns 400 for missing title", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const res = await createSketchbook(sketchbooksRequest({}));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/title/i);

    // No DB record created
    const count = await testDb.sketchbook.count({ where: { userId: user.id } });
    expect(count).toBe(0);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 3. List sketchbooks — reads real DB records
// ══════════════════════════════════════════════════════════════════════════

describe("GET /api/sketchbooks", () => {
  it("returns all sketchbooks for the authenticated user", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    // Create sketchbooks via DB directly
    await testDb.sketchbook.create({ data: { userId: user.id, title: "Book A" } });
    await testDb.sketchbook.create({ data: { userId: user.id, title: "Book B" } });

    const res = await getSketchbooks();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(2);
    const titles = body.map((s: { title: string }) => s.title);
    expect(titles).toContain("Book A");
    expect(titles).toContain("Book B");
  });

  it("does not return sketchbooks belonging to other users", async () => {
    const user1 = await createTestUser({ email: "user1@example.com" });
    const user2 = await createTestUser({ email: "user2@example.com" });
    mockAuth.mockResolvedValue({ user: { email: user1.email } } as any);

    await testDb.sketchbook.create({ data: { userId: user1.id, title: "User1 Book" } });
    await testDb.sketchbook.create({ data: { userId: user2.id, title: "User2 Book" } });

    const res = await getSketchbooks();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].title).toBe("User1 Book");
  });

  it("returns empty array when user has no sketchbooks", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const res = await getSketchbooks();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual([]);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 4. Publish sketchbook — full 2-step Etsy API call sequence
// ══════════════════════════════════════════════════════════════════════════

describe("POST /api/sketchbooks/[id]/publish", () => {
  it("successfully publishes and writes EtsyListing record to DB", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: {
        userId: user.id,
        title: "My Artwork",
        description: "Lovely prints",
        images: ["https://cdn.example.com/art.jpg"],
      },
    });

    const mockFetch = mockEtsyPublishFetch(12345, 999888);
    vi.stubGlobal("fetch", mockFetch);

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, { price: 25.99, shippingProfileId: 77777 }),
      publishParams(sketchbook.id)
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("published");
    expect(body.etsyListingId).toBe("999888");

    // Verify EtsyListing record in DB
    const dbListing = await testDb.etsyListing.findUnique({ where: { id: body.id } });
    expect(dbListing).not.toBeNull();
    expect(dbListing!.status).toBe("published");
    expect(dbListing!.etsyListingId).toBe("999888");
    expect(dbListing!.price).toBe(25.99);
    expect(dbListing!.publishedAt).not.toBeNull();
    expect(dbListing!.sketchbookId).toBe(sketchbook.id);
  });

  it("calls Etsy API with correct shop and state=active", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Art Prints", description: "Nice art" },
    });

    const mockFetch = mockEtsyPublishFetch(99, 100);
    vi.stubGlobal("fetch", mockFetch);

    await publishSketchbook(
      publishRequest(sketchbook.id, { price: 10.0, shippingProfileId: 55 }),
      publishParams(sketchbook.id)
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);

    // Step 1: shop fetch
    expect(mockFetch.mock.calls[0][0]).toBe(
      "https://openapi.etsy.com/v3/application/users/me/shops"
    );
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBe(
      `Bearer ${user.etsyAccessToken}`
    );
    expect(mockFetch.mock.calls[0][1].headers["x-api-key"]).toBe("test-client-id");

    // Step 2: listing create
    expect(mockFetch.mock.calls[1][0]).toBe(
      "https://openapi.etsy.com/v3/application/shops/99/listings"
    );
    const listingBody = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(listingBody.state).toBe("active");
    expect(listingBody.title).toBe("Art Prints");
    expect(listingBody.shipping_profile_id).toBe(55);
    expect(listingBody.price).toBe(10.0);
    expect(listingBody.is_supply).toBe(false);
    expect(listingBody.type).toBe("fixed");
  });

  it("marks listing as failed when Etsy shop fetch returns error, not 500", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Art" },
    });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({ error_description: "Shop not found" }),
    }));

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, { price: 10, shippingProfileId: 99 }),
      publishParams(sketchbook.id)
    );

    // Should return 502 (upstream error), not 500
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBeTruthy();

    // DB listing should be marked failed
    const listings = await testDb.etsyListing.findMany({ where: { sketchbookId: sketchbook.id } });
    expect(listings).toHaveLength(1);
    expect(listings[0].status).toBe("failed");
  });

  it("returns 502 not 500 when Etsy returns 422 on listing creation", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Bad Listing" },
    });

    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [{ shop_id: 42 }] }) })
      .mockResolvedValueOnce({
        ok: false,
        status: 422,
        json: async () => ({ error_description: "taxonomy_id is required" }),
      })
    );

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, { price: 10, shippingProfileId: 99 }),
      publishParams(sketchbook.id)
    );

    // Etsy 422 must surface as 502 (upstream error) not 500 (server error)
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("taxonomy_id is required");
    // The error message should be user-friendly, not an internal stack trace
    expect(body.error).not.toMatch(/Error:/);
  });

  it("returns 404 when sketchbook does not belong to user", async () => {
    const user1 = await createTestUser({ email: "user1@example.com" });
    const user2 = await createTestUser({ email: "user2@example.com" });
    mockAuth.mockResolvedValue({ user: { email: user1.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user2.id, title: "Other User Book" },
    });

    vi.stubGlobal("fetch", vi.fn());

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, { price: 10, shippingProfileId: 99 }),
      publishParams(sketchbook.id)
    );

    expect(res.status).toBe(404);
  });

  it("returns 403 when user has no Etsy connection", async () => {
    const user = await createTestUser({
      etsyAccessToken: null,
      etsyRefreshToken: null,
    });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Unconnected" },
    });

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, { price: 10, shippingProfileId: 99 }),
      publishParams(sketchbook.id)
    );

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/etsy/i);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 5. Token refresh — expired tokens are transparently refreshed
// ══════════════════════════════════════════════════════════════════════════

describe("token refresh", () => {
  it("transparently refreshes an expired token and proceeds with publish", async () => {
    // User has an expired access token
    const user = await createTestUser({
      etsyAccessToken: "expired-access-token",
      etsyRefreshToken: "valid-refresh-token",
      etsyTokenExpiry: new Date(Date.now() - 1000), // expired 1 second ago
    });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Refreshed Publish" },
    });

    const newAccessToken = "refreshed-access-token";

    // fetch calls in order:
    // 1. Token refresh (POST to Etsy token URL)
    // 2. GET shops
    // 3. POST listing
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: newAccessToken,
          refresh_token: "new-refresh-token",
          expires_in: 3600,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: [{ shop_id: 777 }] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ listing_id: 55555 }),
      });
    vi.stubGlobal("fetch", mockFetch);

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, { price: 15, shippingProfileId: 100 }),
      publishParams(sketchbook.id)
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("published");

    // Verify new token was stored in DB
    const updatedUser = await testDb.user.findUnique({ where: { id: user.id } });
    expect(updatedUser!.etsyAccessToken).toBe(newAccessToken);
    expect(updatedUser!.etsyRefreshToken).toBe("new-refresh-token");

    // Token refresh request used the refresh token
    const refreshCall = mockFetch.mock.calls[0];
    expect(refreshCall[0]).toBe("https://api.etsy.com/v3/public/oauth/token");
    const refreshBody = new URLSearchParams(refreshCall[1].body);
    expect(refreshBody.get("grant_type")).toBe("refresh_token");
    expect(refreshBody.get("refresh_token")).toBe("valid-refresh-token");
  });

  it("returns 401 when refresh token is expired", async () => {
    const user = await createTestUser({
      etsyAccessToken: "expired-access-token",
      etsyRefreshToken: "expired-refresh-token",
      etsyTokenExpiry: new Date(Date.now() - 1000),
    });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Expired" },
    });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ error: "invalid_grant" }),
    }));

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, { price: 10, shippingProfileId: 99 }),
      publishParams(sketchbook.id)
    );

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/refresh token/i);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 6. Full user journey: sign up → create → list → publish
// ══════════════════════════════════════════════════════════════════════════

describe("full user journey", () => {
  it("user creates two sketchbooks, lists them, and publishes one", async () => {
    // Simulate a user whose record was written by the OAuth signIn callback
    const user = await createTestUser({
      email: "artist@example.com",
      name: "Jane Artist",
      etsyShopId: "shop-42",
    });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    // Step 1: Create first sketchbook
    const createRes1 = await createSketchbook(sketchbooksRequest({
      title: "Spring Collection",
      description: "Watercolors",
    }));
    expect(createRes1.status).toBe(201);
    const sb1 = await createRes1.json();

    // Step 2: Create second sketchbook
    const createRes2 = await createSketchbook(sketchbooksRequest({
      title: "Summer Collection",
    }));
    expect(createRes2.status).toBe(201);
    const sb2 = await createRes2.json();

    // Step 3: List — should see both
    const listRes = await getSketchbooks();
    expect(listRes.status).toBe(200);
    const list = await listRes.json();
    expect(list).toHaveLength(2);

    // Step 4: Publish the first sketchbook
    const mockFetch = mockEtsyPublishFetch(42, 101010);
    vi.stubGlobal("fetch", mockFetch);

    const publishRes = await publishSketchbook(
      publishRequest(sb1.id, { price: 29.99, shippingProfileId: 8888 }),
      publishParams(sb1.id)
    );
    expect(publishRes.status).toBe(201);
    const publishBody = await publishRes.json();
    expect(publishBody.status).toBe("published");
    expect(publishBody.etsyListingId).toBe("101010");

    // Verify only the published sketchbook has a listing
    const listings = await testDb.etsyListing.findMany({
      where: { sketchbook: { userId: user.id } },
    });
    expect(listings).toHaveLength(1);
    expect(listings[0].sketchbookId).toBe(sb1.id);
    expect(listings[0].status).toBe("published");

    // Second sketchbook has no listing
    const sb2Listings = await testDb.etsyListing.findMany({
      where: { sketchbookId: sb2.id },
    });
    expect(sb2Listings).toHaveLength(0);
  });
});
