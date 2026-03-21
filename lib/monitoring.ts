/**
 * Error monitoring abstraction layer.
 *
 * Currently stubs to structured console output (captured by Vercel log drains).
 * TODO: Replace stub implementation with chosen vendor SDK once CTO approves
 * tooling selection (Sentry / Datadog / Axiom / Highlight.io).
 *
 * To integrate Sentry when approved:
 *   1. `npm install @sentry/nextjs`
 *   2. Set SENTRY_DSN in .env
 *   3. Replace captureException body with:
 *        import * as Sentry from "@sentry/nextjs";
 *        Sentry.captureException(err, { extra: context });
 *   4. Wrap next.config.ts with withSentryConfig(...)
 */

import { logger } from "@/lib/logger";

export interface ErrorContext {
  userId?: string;
  sketchbookId?: string;
  requestId?: string;
  route?: string;
  [key: string]: unknown;
}

/**
 * Capture an unhandled exception with request context.
 * In production, this should route to the chosen APM/error tracking service.
 */
export function captureException(err: unknown, context: ErrorContext = {}): void {
  const log = logger.child(context);

  if (err instanceof Error) {
    log.error("unhandled.exception", {
      errorName: err.name,
      errorMessage: err.message,
    }, err);
  } else {
    log.error("unhandled.exception", { raw: String(err) });
  }

  // TODO: forward to monitoring vendor
  // Example Sentry integration (pending CTO approval):
  // Sentry.withScope((scope) => {
  //   scope.setExtras(context);
  //   Sentry.captureException(err);
  // });
}

/**
 * Record a custom metric event (e.g. publish success/failure rates).
 * Used to feed alert thresholds once a monitoring vendor is configured.
 */
export function recordMetric(
  name: string,
  value: number,
  tags: Record<string, string> = {}
): void {
  logger.info("metric", { metric: name, value, tags });

  // TODO: forward to metrics backend
  // Example Datadog integration (pending CTO approval):
  // statsd.gauge(name, value, Object.entries(tags).map(([k, v]) => `${k}:${v}`));
}
