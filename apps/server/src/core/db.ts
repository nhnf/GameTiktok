import { PrismaClient } from "@prisma/client";

/**
 * SQLite allows one writer at a time. In a busy LIVE every comment writes, and several pooled
 * connections fighting over the file lock end in "Operations timed out" (P1008). One connection
 * makes Prisma queue the writes instead, and no pool timeout lets a burst drain rather than fail.
 */
export function sqliteUrl(url: string): string {
  if (!url.startsWith("file:")) return url;
  const params = new URLSearchParams(url.split("?")[1] ?? "");
  if (!params.has("connection_limit")) params.set("connection_limit", "1");
  if (!params.has("pool_timeout")) params.set("pool_timeout", "0");
  return `${url.split("?")[0]}?${params.toString()}`;
}

// Single shared Prisma client for the process (PRD 47: server-authoritative,
// no per-request client churn).
export const prisma = new PrismaClient({ datasources: { db: { url: sqliteUrl(process.env.DATABASE_URL ?? "") } } });

// WAL: reads (dashboards, history) no longer wait behind writes; busy_timeout covers another
// process (e.g. Prisma Studio) holding the file. Both are best effort.
void prisma
  .$queryRawUnsafe("PRAGMA journal_mode = WAL;")
  .then(() => prisma.$queryRawUnsafe("PRAGMA busy_timeout = 10000;"))
  .catch((err: unknown) => console.error("[db] sqlite pragma failed:", err));
