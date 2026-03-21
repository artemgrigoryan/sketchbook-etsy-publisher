import { NextRequest, NextResponse } from "next/server";

/**
 * Rate limiting middleware for API routes.
 *
 * Uses an in-memory sliding-window counter keyed by IP address.
 * Limits: 60 requests per minute on general API routes, 10/min on the publish endpoint.
 *
 * IMPORTANT — production caveat: This in-memory store is per-process. On serverless
 * platforms (Vercel) where each invocation may be a fresh process, state does not persist
 * between requests. For production rate limiting, replace this with a Redis-backed store
 * (e.g. @upstash/ratelimit with Upstash Redis, or @vercel/kv). The current implementation
 * provides meaningful protection in single-process environments (local dev, Docker, Node servers)
 * and documents intent for distributed replacement.
 */

interface RateLimitWindow {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateLimitWindow>();

// Clean up expired entries periodically to prevent unbounded memory growth.
setInterval(() => {
  const now = Date.now();
  for (const [key, window] of store.entries()) {
    if (window.resetAt < now) store.delete(key);
  }
}, 60_000);

function checkLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const existing = store.get(key);

  if (!existing || existing.resetAt < now) {
    const resetAt = now + windowMs;
    store.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: maxRequests - 1, resetAt };
  }

  existing.count++;
  const allowed = existing.count <= maxRequests;
  return { allowed, remaining: Math.max(0, maxRequests - existing.count), resetAt: existing.resetAt };
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Only rate-limit API routes
  if (!pathname.startsWith("/api")) return NextResponse.next();

  // Skip auth routes — NextAuth handles its own CSRF protection
  if (pathname.startsWith("/api/auth")) return NextResponse.next();

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";

  // Stricter limit for the publish endpoint (calls Etsy API, has side effects)
  const isPublish = pathname.includes("/publish");
  const maxRequests = isPublish ? 10 : 60;
  const windowMs = 60_000; // 1 minute

  const key = `${ip}:${isPublish ? "publish" : "api"}`;
  const { allowed, remaining, resetAt } = checkLimit(key, maxRequests, windowMs);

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
