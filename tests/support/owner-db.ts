// Fixture helpers that use the OWNER connection (bypasses RLS) to prepare data.
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";

export function ownerDb() {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_OWNER_URL });
  return { db: drizzle(pool, { schema }), pool };
}

/** Empties every table of the test database. */
export async function resetDatabase(pool: Pool) {
  const { rows } = await pool.query<{ tablename: string }>(
    "select tablename from pg_tables where schemaname = 'public'",
  );
  const tables = rows.map((r) => `"${r.tablename}"`).join(", ");
  await pool.query("alter table audit_log disable trigger user");
  await pool.query(`truncate ${tables} restart identity cascade`);
  await pool.query("alter table audit_log enable trigger user");
}
