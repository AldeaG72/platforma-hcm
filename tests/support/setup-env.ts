import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
// Tests always run against the separate test database.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.DATABASE_OWNER_URL = process.env.TEST_DATABASE_OWNER_URL;
process.env.REQUIRE_2FA_FOR_PRIVILEGED ??= "true";
