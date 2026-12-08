import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { hcmPool?: Pool; hcmDb?: Database };

function create(): Database {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  // Hosted databases (DATABASE_SSL=require): encrypted connection. The pooler's
  // certificate is not in Node's default trust store, so it is not verified here
  // (test deployment; to verify, add the provider's CA certificate).
  const ssl = process.env.DATABASE_SSL === "require" ? { rejectUnauthorized: false } : undefined;
  const pool = new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX || 10), ssl });
  globalForDb.hcmPool = pool;
  return drizzle(pool, { schema });
}

/**
 * Database handle for the APPLICATION role (Row Level Security applies).
 * Company data must be accessed through `withContext` (src/db/context.ts);
 * direct use of `db` is only for the non-company auth tables.
 */
export const db: Database = globalForDb.hcmDb ?? (globalForDb.hcmDb = create());

export async function closeDb() {
  await globalForDb.hcmPool?.end();
  globalForDb.hcmPool = undefined;
  globalForDb.hcmDb = undefined;
}
