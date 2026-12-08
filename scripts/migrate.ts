// Applies the SQL migrations in ./drizzle using the OWNER connection.
// Usage: npm run db:migrate            (development database)
//        npm run db:migrate -- --test  (test database)
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

config({ path: ".env.local", quiet: true });

async function main() {
  const isTest = process.argv.includes("--test");
  const url = isTest ? process.env.TEST_DATABASE_OWNER_URL : process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("Missing owner database URL in .env.local");
  const pool = new Pool({ connectionString: url, ssl: process.env.DATABASE_SSL === "require" ? { rejectUnauthorized: false } : undefined });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
  console.log(`Migrations applied (${isTest ? "test" : "development"} database).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
