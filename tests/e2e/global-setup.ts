import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { e2eEnv } from "../../playwright.config";

export default function globalSetup() {
  const env = {
    ...process.env,
    DATABASE_URL: e2eEnv.DATABASE_URL,
    DATABASE_OWNER_URL: e2eEnv.DATABASE_OWNER_URL,
    STORAGE_DIR: e2eEnv.STORAGE_DIR,
    NODE_ENV: "development",
  } as NodeJS.ProcessEnv;
  execSync("npx tsx scripts/migrate.ts", { env, stdio: "inherit" });
  execSync("npx tsx scripts/seed.ts", { env, stdio: "inherit" });
  // The database was re-created: a second-factor secret from an earlier run is no longer valid.
  rmSync("test-results/e2e-hr-alfa-totp.txt", { force: true });
}
