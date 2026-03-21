/**
 * Structured JSON logger for server-side use.
 *
 * Outputs newline-delimited JSON (NDJSON) compatible with Vercel log drains,
 * Datadog log pipelines, and most cloud log aggregators.
 *
 * Usage:
 *   import { logger } from "@/lib/logger";
 *   const log = logger.child({ userId, sketchbookId, requestId });
 *   log.info("publish.start", { price, quantity });
 *   log.error("etsy.api.error", { status: 422, body: errBody }, err);
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogContext {
  userId?: string;
  sketchbookId?: string;
  requestId?: string;
  [key: string]: unknown;
}

interface LogEntry {
  level: LogLevel;
  event: string;
  ts: string;
  [key: string]: unknown;
}

const LEVEL_VALUES: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const MIN_LEVEL: LogLevel =
  (process.env.LOG_LEVEL as LogLevel | undefined) ?? "info";

function shouldLog(level: LogLevel): boolean {
  return LEVEL_VALUES[level] >= LEVEL_VALUES[MIN_LEVEL];
}

function write(entry: LogEntry): void {
  const line = JSON.stringify(entry);
  if (entry.level === "error" || entry.level === "warn") {
    console.error(line);
  } else {
    console.log(line);
  }
}

class Logger {
  private ctx: LogContext;

  constructor(ctx: LogContext = {}) {
    this.ctx = ctx;
  }

  child(ctx: LogContext): Logger {
    return new Logger({ ...this.ctx, ...ctx });
  }

  private log(
    level: LogLevel,
    event: string,
    fields?: Record<string, unknown>,
    err?: unknown
  ): void {
    if (!shouldLog(level)) return;

    const entry: LogEntry = {
      level,
      event,
      ts: new Date().toISOString(),
      ...this.ctx,
      ...fields,
    };

    if (err instanceof Error) {
      entry.error = {
        name: err.name,
        message: err.message,
        stack: err.stack,
      };
    } else if (err !== undefined) {
      entry.error = String(err);
    }

    write(entry);
  }

  debug(event: string, fields?: Record<string, unknown>): void {
    this.log("debug", event, fields);
  }

  info(event: string, fields?: Record<string, unknown>): void {
    this.log("info", event, fields);
  }

  warn(event: string, fields?: Record<string, unknown>, err?: unknown): void {
    this.log("warn", event, fields, err);
  }

  error(event: string, fields?: Record<string, unknown>, err?: unknown): void {
    this.log("error", event, fields, err);
  }
}

export const logger = new Logger();
