import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

export const PASSWORD = "Parola-Test-2026";

function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.replace(/=+$/, "").toUpperCase();
  let bits = "";
  for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s) – what an authenticator app shows. */
export function totp(secretBase32: string, offsetSteps = 0): string {
  const counter = Math.floor(Date.now() / 30_000) + offsetSteps;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", base32Decode(secretBase32)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Parolă").fill(password);
  await page.getByRole("button", { name: "Intră în cont" }).click();
}

/** Completes the forced second-factor setup; returns the TOTP secret. */
export async function setUpSecondFactor(page: Page, password = PASSWORD): Promise<string> {
  await expect(page).toHaveURL(/\/account\/security\?setup=required/);
  await page.getByLabel("Parola contului").fill(password);
  await page.getByRole("button", { name: "Continuă" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel(/^Codul din aplicație/).fill(await freshTotp(secret));
  await page.getByRole("button", { name: "Activează" }).click();
  await expect(page.getByText("Verificarea în doi pași este activă")).toBeVisible();
  return secret;
}

const usedCodes = new Map<string, string>();

/**
 * A code not used before: the platform refuses a code that was already used
 * (replay protection), so when the current one was, wait for the next 30 s window.
 */
export async function freshTotp(secret: string): Promise<string> {
  let code = totp(secret);
  while (usedCodes.get(secret) === code) {
    await new Promise((r) => setTimeout(r, 1000));
    code = totp(secret);
  }
  usedCodes.set(secret, code);
  return code;
}

/** Signs in a user that already has 2FA (code from the authenticator). */
export async function signInWith2fa(page: Page, email: string, secret: string, password = PASSWORD) {
  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/login\/2fa/);
  await page.getByLabel(/^Cod( \*)?$/).fill(await freshTotp(secret));
  await page.getByRole("button", { name: "Verifică" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Latest dev-mailbox link sent to an address. */
export async function latestEmailLink(page: Page, to: string, pathPart: string): Promise<string> {
  await page.goto("/dev/emails");
  const mail = page.getByTestId("dev-email").filter({ has: page.getByTestId("dev-email-to").getByText(to, { exact: true }) }).first();
  const href = await mail.locator(`a[href*="${pathPart}"]`).first().getAttribute("href");
  if (!href) throw new Error(`No ${pathPart} link for ${to}`);
  return new URL(href).pathname + new URL(href).search;
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Meniul contului" }).click();
  await page.getByRole("menuitem", { name: "Ieșire" }).click();
  await expect(page).toHaveURL(/\/login/);
}

// HR of Alfa sets up the second factor once per run (stage 2); later spec files
// reuse the secret, kept in the test output folder (fictitious account).
const SECRET_FILE = "test-results/e2e-hr-alfa-totp.txt";
export const HR_ALFA = "hr@alfa.test";

export function rememberHrAlfaSecret(secret: string) {
  mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
  writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
}

/** Signs in as HR of Alfa with 2FA, setting the second factor up if this run has not done it yet. */
export async function hrAlfa(page: Page) {
  if (existsSync(SECRET_FILE)) return signInWith2fa(page, HR_ALFA, readFileSync(SECRET_FILE, "utf8").trim());
  await signIn(page, HR_ALFA);
  rememberHrAlfaSecret(await setUpSecondFactor(page));
}
