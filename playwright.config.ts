import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run the production build against a separate database
// (hcm_e2e), re-created with fictitious data before every run.
const PORT = 3100;
const E2E_DB = "hcm_e2e";
const env = {
  DATABASE_URL: `postgres://hcm_app:hcm_app_dev@localhost:5432/${E2E_DB}`,
  DATABASE_OWNER_URL: `postgres://hcm_owner:hcm_owner_dev@localhost:5432/${E2E_DB}`,
  STORAGE_DIR: "./test-results/e2e-storage",
  BETTER_AUTH_URL: `http://localhost:${PORT}`,
  SMTP_URL: "",
  NODE_ENV: "production",
};

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // Some tests wait for a fresh 2FA code (30 s window).
  timeout: 90_000,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "ro-RO",
    timezoneId: "Europe/Bucharest",
    trace: "off",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { ...env, E2E_DEV_MAILBOX: "1" },
  },
});

export { env as e2eEnv };
