import { NextResponse } from "next/server";

const ETSY_TAXONOMY_URL =
  "https://openapi.etsy.com/v3/application/seller-taxonomy/nodes";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// In-memory cache: taxonomy changes rarely (Etsy updates infrequently)
let cachedAt: number | null = null;
let cachedBody: unknown = null;

// GET /api/taxonomy — returns the full Etsy seller taxonomy tree.
// No auth required: fetches with app-level API key only.
// Result is cached in-memory for 24 hours.
export async function GET() {
  const apiKey = process.env.ETSY_CLIENT_ID;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Etsy API key not configured" },
      { status: 503 }
    );
  }

  const now = Date.now();
  if (cachedBody !== null && cachedAt !== null && now - cachedAt < CACHE_TTL_MS) {
    return NextResponse.json(cachedBody, {
      headers: { "X-Cache": "HIT" },
    });
  }

  let res: Response;
  try {
    res = await fetch(ETSY_TAXONOMY_URL, {
      headers: { "x-api-key": apiKey },
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to reach Etsy API" },
      { status: 502 }
    );
  }

  if (!res.ok) {
    return NextResponse.json(
      { error: `Etsy API returned ${res.status}` },
      { status: 502 }
    );
  }

  const data = await res.json();
  cachedAt = now;
  cachedBody = data;

  return NextResponse.json(data, {
    headers: { "X-Cache": "MISS" },
  });
}

// Export for testing: allows resetting cache state between tests
export function resetTaxonomyCache() {
  cachedAt = null;
  cachedBody = null;
}
