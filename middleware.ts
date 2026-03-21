import { NextRequest, NextResponse } from "next/server";

/**
 * Rate limiting middleware for API routes (DAR-51).
 *
 * Uses @upstash/ratelimit (sliding-window, Redis-backed) in production.
 * Falls back to an in-memory store when UPSTASH_REDIS_REST_URL is not set
 * so local development works without Redis.
 *
 * Limits:
 *  - General API routes: 60 requests / minute per IP
 *  - Publish endpoint:   10 requests / minute per IP (Etsy API, side-effects)
 *
 * Required env vars (production):
 *  UPSTASH_REDIS_REST_URL   — from Upstash console or Vercel KV integration
 *  UPSTASH_REDIS_REST_TOKEN — from Upstash console or Vercel KV integration
 */

// ── Shared result type ───────────────────────────────────────────────────────

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number; // epoch ms
}

// ── In-memory fallback (local dev only) ─────────────────────────────────────

interface RateLimitWindow {
  count: number;
  resetAt: number;
}

const memStore = new Map<string, RateLimitWindow>();

// Prune expired entries to prevent unbounded growth.
setInterval(() => {
  const now = Date.now();
  for (const [key, window] of memStore.entries()) {
    if (window.resetAt < now) memStore.delete(key);
  }
}, 60_000);

function checkMemoryLimit(key: string, maxRequests: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const existing = memStore.get(key);

  if (!existing || existing.resetAt < now) {
    const resetAt = now + windowMs;
    memStore.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: maxRequests - 1, resetAt };
  }

  existing.count++;
  const allowed = existing.count <= maxRequests;
  return { allowed, remaining: Math.max(0, maxRequests - existing.count), resetAt: existing.resetAt };
}

// ── Redis-backed limiter (production) ───────────────────────────────────────

let upstashLimiterGeneral: import("@upstash/ratelimit").Ratelimit | null = null;
let upstashLimiterPublish: import("@upstash/ratelimit").Ratelimit | null = null;

function getUpstashLimiters() {
  if (upstashLimiterGeneral && upstashLimiterPublish) {
    return { general: upstashLimiterGeneral, publish: upstashLimiterPublish };
  }

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  // Dynamic import to avoid bundling Redis client in local-dev builds
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Ratelimit } = require("@upstash/ratelimit") as typeof import("@upstash/ratelimit");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Redis } = require("@upstash/redis") as typeof import("@upstash/redis");

  const redis = new Redis({ url, token });

  upstashLimiterGeneral = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(60, "1 m"),
    prefix: "rl:api",
  });

  upstashLimiterPublish = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "1 m"),
    prefix: "rl:publish",
  });

  return { general: upstashLimiterGeneral, publish: upstashLimiterPublish };
}

async function checkRedisLimit(
  key: string,
  isPublish: boolean
): Promise<RateLimitResult | null> {
  const limiters = getUpstashLimiters();
  if (!limiters) return null;

  const limiter = isPublish ? limiters.publish : limiters.general;
  const result = await limiter.limit(key);

  return {
    allowed: result.success,
    remaining: result.remaining,
    resetAt: result.reset,
  };
}

// ── Middleware ───────────────────────────────────────────────────────────────

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Only rate-limit API routes
  if (!pathname.startsWith("/api")) return NextResponse.next();

  // Skip auth routes — NextAuth handles its own CSRF protection
  if (pathname.startsWith("/api/auth")) return NextResponse.next();

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";

  const isPublish = pathname.includes("/publish");
  const maxRequests = isPublish ? 10 : 60;
  const windowMs = 60_000;
  const key = `${ip}:${isPublish ? "publish" : "api"}`;

  // Try Redis first; fall back to in-memory
  const result =
    (await checkRedisLimit(key, isPublish)) ??
    checkMemoryLimit(key, maxRequests, windowMs);

  const { allowed, remaining, resetAt } = result;

  const headers = new Headers();
  headers.set("X-RateLimit-Limit", String(maxRequests));
  headers.set("X-RateLimit-Remaining", String(remaining));
  headers.set("X-RateLimit-Reset", String(Math.ceil(resetAt / 1000)));

  if (!allowed) {
    headers.set("Retry-After", String(Math.ceil((resetAt - Date.now()) / 1000)));
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      { status: 429, headers }
    );
  }

  const response = NextResponse.next();
  headers.forEach((value, name) => response.headers.set(name, value));
  return response;
}

export const config = {
  matcher: "/api/:path*",
};
