// Runs at deployment build time (vercel.json): applies the migrations and, ONLY on
// an online TEST deployment (TEST_SEED=1) whose database is still empty, loads
// the fictitious data (SPEC §15.3). Never seeds a database that has companies.
import { spawnSync } from "node:child_process";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

async function main() {
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) {
    console.log("deploy-db: DATABASE_OWNER_URL not set, skipping migrations.");
    return;
  }
  const pool = new Pool({ connectionString: url, ssl: process.env.DATABASE_SSL === "require" ? { rejectUnauthorized: false } : undefined });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  console.log("deploy-db: migrations applied.");
  const { rows } = await pool.query<{ n: number }>("select count(*)::int as n from company");
  await pool.end();
  if (process.env.TEST_SEED !== "1") return;
  if (rows[0].n > 0) {
    console.log("deploy-db: database already has data, no seed.");
    return;
  }
  console.log("deploy-db: empty test database, loading fictitious data.");
  const res = spawnSync("npx", ["tsx", "scripts/seed.ts"], { stdio: "inherit", env: process.env });
  if (res.status !== 0) throw new Error("seed failed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
