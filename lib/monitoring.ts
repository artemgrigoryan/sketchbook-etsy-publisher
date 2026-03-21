/**
 * Error monitoring abstraction layer.
 *
 * Uses Sentry for error capture and alerting (DAR-49 approved, DAR-52 wired).
 * Falls back to structured console output when SENTRY_DSN is not set (local dev).
 *
 * To swap providers in the future:
 *   Replace Sentry.captureException() with the new vendor SDK here.
 *   No other files need to change.
 */

import * as Sentry from "@sentry/nextjs";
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
 * Routes to Sentry when SENTRY_DSN is configured, falls back to structured logs.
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

  Sentry.withScope((scope) => {
    scope.setExtras(context);
    Sentry.captureException(err);
  });
}

/**
 * Record a custom metric event (e.g. publish success/failure rates).
 * Used to feed alert thresholds in Sentry performance monitoring.
 */
export function recordMetric(
  name: string,
  value: number,
  tags: Record<string, string> = {}
): void {
  logger.info("metric", { metric: name, value, tags });

  // Emit as a Sentry span measurement so it appears in performance traces
  const activeSpan = Sentry.getActiveSpan();
  if (activeSpan) {
    Sentry.setMeasurement(name, value, "none");
    for (const [k, v] of Object.entries(tags)) {
      Sentry.getCurrentScope().setTag(k, v);
    }
  }
}
