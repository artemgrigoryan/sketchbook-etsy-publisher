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
 *   TOKEN_ENCRYPTION_KEY=<64-char-hex> \
 *   vitest run __tests__/integration/journey.test.ts
 */

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// ── IMPORTANT: db.ts must be imported first. It sets globalThis.prisma
// before lib/prisma.ts is loaded, so route handlers connect to the test DB. ──
import { testDb, resetDatabase, createTestUser } from "./db";

// ── Auth mock: still mock next-auth since OAuth is external ─────────────
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { GET as getSketchbooks, POST as createSketchbook } from "@/app/api/sketchbooks/route";
import { POST as publishSketchbook } from "@/app/api/sketchbooks/[id]/publish/route";

const mockAuth = vi.mocked(auth);

// ── Helpers ───────────────────────────────────────────────────────────────

function sketchbooksGetRequest(params?: Record<string, string>) {
  const url = new URL("http://localhost/api/sketchbooks");
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  }
  return new NextRequest(url);
}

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

/** Valid publish payload per current PublishSchema */
const VALID_PUBLISH_BODY = {
  price: 25.99,
  shippingProfileId: 77777,
  quantity: 1,
  taxonomyId: 2078,
  whoMade: "i_did",
  whenMade: "made_to_order",
};

/**
 * Build a mock fetch for the single Etsy listing create call.
 * (The route now uses stored etsyShopId, so no shop fetch is needed.)
 */
function mockEtsyListingFetch(listingId: number) {
  return vi.fn().mockResolvedValueOnce({
    ok: true,
    json: async () => ({ listing_id: listingId }),
  });
}

// ── Lifecycle ─────────────────────────────────────────────────────────────

beforeAll(async () => {
  const url = process.env.DATABASE_URL ?? "postgresql://paperclip:paperclip@db:5432/sketchbook_test";
  if (!url.includes("sketchbook_test")) {
    throw new Error(`Integration tests must run against sketchbook_test, got: ${url}`);
  }
  process.env.ETSY_CLIENT_ID = "test-client-id";
  // TOKEN_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)
  if (!process.env.TOKEN_ENCRYPTION_KEY) {
    process.env.TOKEN_ENCRYPTION_KEY = "0".repeat(64);
  }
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
    const res = await getSketchbooks(sketchbooksGetRequest());
    expect(res.status).toBe(401);
  });

  it("POST /api/sketchbooks returns 401", async () => {
    mockAuth.mockResolvedValue(null as any);
    const res = await createSketchbook(sketchbooksRequest({ title: "Test" }));
    expect(res.status).toBe(401);
  });

  it("POST /api/sketchbooks/[id]/publish returns 401", async () => {
    mockAuth.mockResolvedValue(null as any);
    const res = await publishSketchbook(
      publishRequest("sb-1", VALID_PUBLISH_BODY),
      publishParams("sb-1")
    );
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

  it("returns 400 for missing title — no DB record created", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const res = await createSketchbook(sketchbooksRequest({}));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/title/i);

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

    await testDb.sketchbook.create({ data: { userId: user.id, title: "Book A" } });
    await testDb.sketchbook.create({ data: { userId: user.id, title: "Book B" } });

    const res = await getSketchbooks(sketchbooksGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    const titles = body.data.map((s: { title: string }) => s.title);
    expect(titles).toContain("Book A");
    expect(titles).toContain("Book B");
  });

  it("does not return sketchbooks belonging to other users", async () => {
    const user1 = await createTestUser({ email: "user1@example.com" });
    const user2 = await createTestUser({ email: "user2@example.com" });
    mockAuth.mockResolvedValue({ user: { email: user1.email } } as any);

    await testDb.sketchbook.create({ data: { userId: user1.id, title: "User1 Book" } });
    await testDb.sketchbook.create({ data: { userId: user2.id, title: "User2 Book" } });

    const res = await getSketchbooks(sketchbooksGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].title).toBe("User1 Book");
  });

  it("returns empty array when user has no sketchbooks", async () => {
    const user = await createTestUser();
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const res = await getSketchbooks(sketchbooksGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([]);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 4. Publish sketchbook — Etsy listing creation
// ══════════════════════════════════════════════════════════════════════════

describe("POST /api/sketchbooks/[id]/publish", () => {
  it("successfully publishes and writes EtsyListing record to DB", async () => {
    const user = await createTestUser({ etsyShopId: "etsy-shop-42" });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: {
        userId: user.id,
        title: "My Artwork",
        description: "Lovely prints",
        images: ["https://cdn.example.com/art.jpg"],
      },
    });

    vi.stubGlobal("fetch", mockEtsyListingFetch(999888));

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, VALID_PUBLISH_BODY),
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

  it("calls Etsy listing API with correct payload: state=active, price Money object, correct scopes", async () => {
    const plainAccessToken = "plain-access-token-123";
    const user = await createTestUser({
      rawAccessToken: plainAccessToken,
      etsyShopId: "shop-99",
    });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Art Prints", description: "Nice art" },
    });

    const mockFetch = mockEtsyListingFetch(100);
    vi.stubGlobal("fetch", mockFetch);

    await publishSketchbook(
      publishRequest(sketchbook.id, {
        price: 10.50,
        shippingProfileId: 55,
        quantity: 3,
        taxonomyId: 2078,
        whoMade: "i_did",
        whenMade: "made_to_order",
      }),
      publishParams(sketchbook.id)
    );

    // Single Etsy API call (shop ID from stored etsyShopId, not fetched)
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe(
      "https://openapi.etsy.com/v3/application/shops/shop-99/listings"
    );

    const listingBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    // state=active (direct publish, no draft)
    expect(listingBody.state).toBe("active");
    // Price as Money object (amount in cents)
    expect(listingBody.price).toEqual({ amount: 1050, divisor: 100, currency_code: "USD" });
    expect(listingBody.title).toBe("Art Prints");
    expect(listingBody.shipping_profile_id).toBe(55);
    expect(listingBody.quantity).toBe(3);
    expect(listingBody.taxonomy_id).toBe(2078);
    expect(listingBody.who_made).toBe("i_did");
    expect(listingBody.when_made).toBe("made_to_order");
    expect(listingBody.is_supply).toBe(false);
    expect(listingBody.type).toBe("fixed");

    // Auth header uses decrypted token
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${plainAccessToken}`);
    expect(mockFetch.mock.calls[0][1].headers["x-api-key"]).toBe("test-client-id");
  });

  it("marks listing as failed and returns 502 (not 500) when Etsy returns error", async () => {
    const user = await createTestUser({ etsyShopId: "shop-123" });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Art" },
    });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({ error_description: "Missing required field" }),
    }));

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, VALID_PUBLISH_BODY),
      publishParams(sketchbook.id)
    );

    // Must return 502 (upstream error), not 500 (unhandled exception)
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBeTruthy();
    expect(body.error).not.toMatch(/Error:/);

    // DB listing should be marked failed
    const listings = await testDb.etsyListing.findMany({ where: { sketchbookId: sketchbook.id } });
    expect(listings).toHaveLength(1);
    expect(listings[0].status).toBe("failed");
  });

  it("Etsy 422 surfaces as 502 with user-friendly error message, not a raw stack trace", async () => {
    const user = await createTestUser({ etsyShopId: "shop-123" });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Bad Listing" },
    });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({ error_description: "taxonomy_id is required" }),
    }));

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, VALID_PUBLISH_BODY),
      publishParams(sketchbook.id)
    );

    // 502 not 500 (502 = bad gateway, expected for upstream API error)
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("taxonomy_id is required");
    // No internal stack trace in error response
    expect(body.error).not.toMatch(/Error:/);
    expect(body.error).not.toMatch(/at Module/);
  });

  it("returns 403 when user has no etsyShopId", async () => {
    const user = await createTestUser({ etsyShopId: null });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "No Shop" },
    });

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, VALID_PUBLISH_BODY),
      publishParams(sketchbook.id)
    );

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/etsy shop/i);
  });

  it("returns 403 when user has no Etsy connection", async () => {
    const user = await createTestUser({
      etsyAccessToken: null,
      etsyRefreshToken: null,
      etsyShopId: "shop-123",
    });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Unconnected" },
    });

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, VALID_PUBLISH_BODY),
      publishParams(sketchbook.id)
    );

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/etsy/i);
  });

  it("returns 404 when sketchbook does not belong to user", async () => {
    const user1 = await createTestUser({ email: "user1@example.com" });
    const user2 = await createTestUser({ email: "user2@example.com" });
    mockAuth.mockResolvedValue({ user: { email: user1.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user2.id, title: "Other User Book" },
    });

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, VALID_PUBLISH_BODY),
      publishParams(sketchbook.id)
    );

    expect(res.status).toBe(404);
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 5. Token refresh — expired tokens are transparently refreshed
// ══════════════════════════════════════════════════════════════════════════

describe("token refresh", () => {
  it("transparently refreshes an expired token and proceeds with publish", async () => {
    const plainRefreshToken = "valid-refresh-token";
    const user = await createTestUser({
      rawAccessToken: "expired-access-token",
      rawRefreshToken: plainRefreshToken,
      etsyTokenExpiry: new Date(Date.now() - 1000), // expired 1 second ago
      etsyShopId: "shop-777",
    });
    mockAuth.mockResolvedValue({ user: { email: user.email } } as any);

    const sketchbook = await testDb.sketchbook.create({
      data: { userId: user.id, title: "Refreshed Publish" },
    });

    const newAccessToken = "refreshed-access-token";

    // fetch calls in order:
    // 1. Token refresh (POST to Etsy token URL)
    // 2. POST listing create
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
        json: async () => ({ listing_id: 55555 }),
      });
    vi.stubGlobal("fetch", mockFetch);

    const res = await publishSketchbook(
      publishRequest(sketchbook.id, VALID_PUBLISH_BODY),
      publishParams(sketchbook.id)
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("published");

    // New tokens were stored in DB (encrypted)
    const updatedUser = await testDb.user.findUnique({ where: { id: user.id } });
    expect(updatedUser!.etsyAccessToken).not.toBeNull();
    expect(updatedUser!.etsyRefreshToken).not.toBeNull();
    // Stored as ciphertext — not equal to plaintext
    expect(updatedUser!.etsyAccessToken).not.toBe(newAccessToken);

    // Token refresh request used the correct (decrypted) refresh token
    const refreshCall = mockFetch.mock.calls[0];
    expect(refreshCall[0]).toBe("https://api.etsy.com/v3/public/oauth/token");
    const refreshBody = new URLSearchParams(refreshCall[1].body);
    expect(refreshBody.get("grant_type")).toBe("refresh_token");
    expect(refreshBody.get("refresh_token")).toBe(plainRefreshToken);
  });

  it("returns 401 when refresh token is expired", async () => {
    const user = await createTestUser({
      rawAccessToken: "expired-access-token",
      rawRefreshToken: "expired-refresh-token",
      etsyTokenExpiry: new Date(Date.now() - 1000),
      etsyShopId: "shop-123",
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
      publishRequest(sketchbook.id, VALID_PUBLISH_BODY),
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

    // Step 3: List — both are visible
    const listRes = await getSketchbooks(sketchbooksGetRequest());
    expect(listRes.status).toBe(200);
    const list = await listRes.json();
    expect(list.data).toHaveLength(2);

    // Step 4: Publish the first sketchbook
    vi.stubGlobal("fetch", mockEtsyListingFetch(101010));

    const publishRes = await publishSketchbook(
      publishRequest(sb1.id, VALID_PUBLISH_BODY),
      publishParams(sb1.id)
    );
    expect(publishRes.status).toBe(201);
    const publishBody = await publishRes.json();
    expect(publishBody.status).toBe("published");
    expect(publishBody.etsyListingId).toBe("101010");

    // Only the published sketchbook has a listing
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
