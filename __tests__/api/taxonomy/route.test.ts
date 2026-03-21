import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { GET, resetTaxonomyCache } from "@/app/api/taxonomy/route";

beforeEach(() => {
  vi.unstubAllGlobals();
  resetTaxonomyCache();
  process.env.ETSY_CLIENT_ID = "test-api-key";
});

afterEach(() => {
  delete process.env.ETSY_CLIENT_ID;
  resetTaxonomyCache();
});

describe("GET /api/taxonomy", () => {
  it("returns 503 when ETSY_CLIENT_ID is not configured", async () => {
    delete process.env.ETSY_CLIENT_ID;

    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toMatch(/api key not configured/i);
  });

  it("returns 502 when Etsy API call fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

    const res = await GET();
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toMatch(/failed to reach etsy/i);
  });

  it("returns 502 when Etsy API returns non-OK status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));

    const res = await GET();
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toMatch(/403/);
  });

  it("fetches taxonomy from Etsy and returns data with X-Cache: MISS on first call", async () => {
    const taxonomyData = { results: [{ id: 1, name: "Art" }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => taxonomyData,
    }));

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Cache")).toBe("MISS");
    const body = await res.json();
    expect(body).toEqual(taxonomyData);

    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      "https://openapi.etsy.com/v3/application/seller-taxonomy/nodes",
      expect.objectContaining({
        headers: expect.objectContaining({ "x-api-key": "test-api-key" }),
      })
    );
  });

  it("returns cached result with X-Cache: HIT on subsequent calls", async () => {
    const taxonomyData = { results: [{ id: 1, name: "Art" }] };
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => taxonomyData,
    });
    vi.stubGlobal("fetch", mockFetch);

    // First call — cache miss
    await GET();
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Second call — cache hit, fetch not called again
    const res = await GET();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(res.headers.get("X-Cache")).toBe("HIT");
    const body = await res.json();
    expect(body).toEqual(taxonomyData);
  });

  it("re-fetches after cache is reset", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ results: [] }),
    });
    vi.stubGlobal("fetch", mockFetch);

    await GET();
    expect(mockFetch).toHaveBeenCalledTimes(1);

    resetTaxonomyCache();

    await GET();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
