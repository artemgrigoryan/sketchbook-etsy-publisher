import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

/**
 * Connection pool for Vercel serverless (DAR-28).
 *
 * Serverless functions can spawn many concurrent instances, each holding
 * DB connections. Without a pool cap, a traffic spike exhausts Postgres
 * max_connections (~100 for most managed services).
 *
 * Strategy:
 *  - max: 3 — each function instance holds at most 3 connections
 *  - idleTimeoutMillis: 10_000 — release idle connections after 10s
 *    (Vercel function TTL is ~10-30s, so this prevents connection leaks)
 *  - connectionTimeoutMillis: 5_000 — fail fast rather than queue forever
 *
 * For external PgBouncer/Supabase Pooler: set DATABASE_URL to the pooler
 * endpoint (port 6543) and append ?pgbouncer=true to the URL.
 */
function createPool(): Pool {
  return new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
  });
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  const pool = createPool();
  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
