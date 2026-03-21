import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

const securityHeaders = [
  // Prevent clickjacking — disallow embedding in any frame
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  // Prevent MIME-type sniffing — browser must honour declared content-type
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  // Referrer — send origin only; prevents OAuth token leakage in Referer header
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  // HSTS — enforce HTTPS for 1 year, including subdomains
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  // Permissions Policy — disable unused browser APIs
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  // Content Security Policy — tuned for NextAuth, Etsy OAuth, Google Fonts, Sentry
  // NOTE: 'unsafe-inline' for scripts is required by Next.js inline script hydration.
  // Remove it once Next.js nonce support (experimental) is adopted.
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      // Next.js inline script chunks + Sentry replay SDK
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://browser.sentry-cdn.com",
      // Next.js styled-jsx, Tailwind inline styles
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      // Google Fonts webfonts
      "font-src 'self' https://fonts.gstatic.com",
      // Images: self, data URIs (next/image optimisation), Etsy CDN
      "img-src 'self' data: https://i.etsystatic.com https://img.etsystatic.com",
      // API calls: self + Sentry error ingestion
      "connect-src 'self' https://*.sentry.io https://sentry.io",
      // NextAuth OAuth redirects to Etsy
      "form-action 'self' https://www.etsy.com",
      // Prevent this page from being embedded anywhere (belt + suspenders with X-Frame-Options)
      "frame-ancestors 'none'",
      // Block mixed content
      "upgrade-insecure-requests",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // Apply security headers to all routes
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  // Sentry organization and project (set in environment or here)
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // Upload source maps to Sentry for readable stack traces in error reports.
  // Requires SENTRY_AUTH_TOKEN env var.
  widenClientFileUpload: true,

  // Automatically tree-shake Sentry logger statements to reduce bundle size
  disableLogger: true,

  // Enables automatic instrumentation of Vercel Cron Monitors.
  automaticVercelMonitors: true,
});
