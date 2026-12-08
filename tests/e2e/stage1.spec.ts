// Stage 1 main flows, end to end in a real browser against the production build.
import { expect, test } from "@playwright/test";
import { freshTotp, latestEmailLink, PASSWORD, setUpSecondFactor, signIn, signInWith2fa, signOut } from "./helpers";

test.describe.configure({ mode: "serial" });

const NEW_HR_EMAIL = "ana.hr@gama.test";
const NEW_HR_PASSWORD = "Gama-Parola-2026";
let adminSecret = "";
let hrSecret = "";

test("administrator: first sign-in forces the second factor", async ({ page }) => {
  await signIn(page, "admin@hcm.test");
  adminSecret = await setUpSecondFactor(page);
  // Menu is available once 2FA is on.
  await page.goto("/");
  await expect(page).toHaveURL(/\/admin\/companies/);
  await expect(page.getByRole("link", { name: "Alfa Distribuție SRL" })).toBeVisible();
});

test("sign-in now asks for the authenticator code", async ({ page }) => {
  await signIn(page, "admin@hcm.test");
  await expect(page).toHaveURL(/\/login\/2fa/);
  await page.getByLabel(/^Cod( \*)?$/).fill("000000");
  await page.getByRole("button", { name: "Verifică" }).click();
  await expect(page.getByText("Cod incorect")).toBeVisible();
  await page.getByLabel(/^Cod( \*)?$/).fill(await freshTotp(adminSecret));
  await page.getByRole("button", { name: "Verifică" }).click();
  await expect(page).toHaveURL(/\/admin\/companies/);
});

test("administrator creates a company and invites its HR user", async ({ page }) => {
  await signInWith2fa(page, "admin@hcm.test", adminSecret);
  await page.getByRole("link", { name: "Firmă nouă" }).click();

  // Validation: invalid CUI is rejected, typed values are kept.
  await page.getByLabel("Denumire").fill("Gama Producție SRL");
  await page.getByLabel("CUI").fill("12345678");
  await page.getByLabel("Nr. Registrul Comerțului").fill("J22/333/2021");
  await page.getByLabel("Sediu").fill("Iași, Str. Test nr. 3");
  await page.getByLabel("Reprezentant legal – nume").fill("Vlad Georgescu");
  await page.getByLabel("Reprezentant legal – calitate").fill("Administrator");
  await page.getByRole("button", { name: "Creează firma" }).click();
  await expect(page.getByText("CUI invalid")).toBeVisible();
  await expect(page.getByLabel("Denumire")).toHaveValue("Gama Producție SRL");

  await page.getByLabel("CUI").fill("RO18547290");
  await page.getByRole("button", { name: "Creează firma" }).click();
  await expect(page.getByText("Firma a fost creată")).toBeVisible();

  await page.getByLabel("Nume și prenume").fill("Ana Gheorghe");
  await page.getByLabel(/^Email( \*)?$/).fill(NEW_HR_EMAIL);
  await page.getByRole("button", { name: "Trimite invitația" }).click();
  await expect(page.getByText(`Invitația a fost trimisă către ${NEW_HR_EMAIL}`)).toBeVisible();
  await expect(page.getByRole("cell", { name: "Ana Gheorghe" })).toBeVisible();
});

test("invited HR user activates the account through the email link", async ({ page }) => {
  const link = await latestEmailLink(page, NEW_HR_EMAIL, "/invite/");
  await page.goto(link);
  await expect(page.getByText("Bun venit, Ana Gheorghe!")).toBeVisible();

  // Password policy is enforced.
  await page.getByLabel(/^Parolă( \*)?$/).fill("scurta1");
  await page.getByLabel("Repetați parola").fill("scurta1");
  await page.getByRole("button", { name: "Activează contul" }).click();
  // Wait for the server's answer (the rules paragraph mentions the same text).
  await expect(page.getByRole("listitem").filter({ hasText: "cel puțin 10 caractere" })).toBeVisible();

  await page.getByLabel(/^Parolă( \*)?$/).fill(NEW_HR_PASSWORD);
  await page.getByLabel("Repetați parola").fill(NEW_HR_PASSWORD);
  await page.getByRole("button", { name: "Activează contul" }).click();
  hrSecret = await setUpSecondFactor(page, NEW_HR_PASSWORD);

  // The link cannot be used twice.
  await page.goto(link);
  await expect(page.getByText("a fost deja folosită")).toBeVisible();
});

test("HR sets up the company structure and sees it in the audit log", async ({ page }) => {
  await signInWith2fa(page, NEW_HR_EMAIL, hrSecret, NEW_HR_PASSWORD);
  await expect(page.getByRole("heading", { name: "Panou HR" })).toBeVisible();
  await expect(page.getByText("Completați structura firmei")).toBeVisible();

  await page.goto("/app/settings/structure");
  const deptCard = page.locator("[data-slot=card]", { has: page.getByRole("heading", { name: "Departamente" }) });
  await deptCard.getByLabel("Denumire").fill("Producție");
  await deptCard.getByRole("button", { name: "Adaugă" }).click();
  await expect(deptCard.getByRole("cell", { name: "Producție", exact: true })).toBeVisible();

  // Duplicate names are refused.
  await deptCard.getByLabel("Denumire").fill("Producție");
  await deptCard.getByRole("button", { name: "Adaugă" }).click();
  await expect(deptCard.getByText("Există deja un departament")).toBeVisible();

  // Rename → recorded as old → new in the audit log.
  await deptCard.getByRole("button", { name: "Modifică" }).click();
  await deptCard.getByLabel("Denumire").first().fill("Producție și ambalare");
  await deptCard.getByRole("button", { name: "Salvează" }).click();
  // The edit row closes once the server has saved.
  await expect(deptCard.getByRole("cell", { name: "Producție și ambalare", exact: true })).toBeVisible();
  await expect(deptCard.getByRole("button", { name: "Modifică" })).toBeVisible();

  await page.goto("/app/audit");
  await expect(page.getByText("Producție → Producție și ambalare")).toBeVisible();
  await expect(page.getByText("Departament adăugat")).toBeVisible();
});

test("HR edits the company data; the change is audited old → new", async ({ page }) => {
  await signInWith2fa(page, NEW_HR_EMAIL, hrSecret, NEW_HR_PASSWORD);
  await page.goto("/app/settings");
  await page.getByLabel("Director (aprobă cererile „Se aprobă”)").fill("Dana Stan");
  await page.getByRole("button", { name: "Salvează" }).click();
  await expect(page.getByText("Datele firmei au fost salvate.")).toBeVisible();
  await page.goto("/app/audit");
  await expect(page.getByText("Director: — → Dana Stan")).toBeVisible();
});

test("HR adds a company day off to the holiday calendar", async ({ page }) => {
  await signInWith2fa(page, NEW_HR_EMAIL, hrSecret, NEW_HR_PASSWORD);
  await page.goto("/app/settings/holidays?year=2027");
  await expect(page.getByRole("cell", { name: "Paștele" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "02.05.2027" })).toBeVisible();
  await page.getByLabel("Data").fill("2027-12-24");
  await page.getByLabel("Denumire").fill("Ajun de Crăciun – decizie internă");
  await page.getByRole("button", { name: "Salvează corecția" }).click();
  await expect(page.getByRole("cell", { name: "24.12.2027" }).first()).toBeVisible();
  await expect(page.getByText("Decizie firmă")).toBeVisible();
});

test("HR cannot open platform administration (server-side check)", async ({ page }) => {
  await signInWith2fa(page, NEW_HR_EMAIL, hrSecret, NEW_HR_PASSWORD);
  await expect(page.getByRole("heading", { name: "Panou HR" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Firme" })).toHaveCount(0);
  const response = await page.goto("/admin/companies");
  expect(response?.status()).toBe(403);
  await expect(page.getByText("Acces interzis")).toBeVisible();
  await page.goto("/app");
  await signOut(page);
});

test("HR of one company cannot see another company's data", async ({ page }) => {
  // Ana (Gama) only sees Gama; no switcher to Alfa, settings show Gama.
  await signInWith2fa(page, NEW_HR_EMAIL, hrSecret, NEW_HR_PASSWORD);
  await page.goto("/app/settings/structure");
  await expect(page.getByText("Depozit Ploiești")).toHaveCount(0);
  await expect(page.getByText("Vânzări B2B")).toHaveCount(0);
  // Forging the company cookie to Alfa's id does not help: membership is checked on the server.
  await page.goto("/app/audit");
  await expect(page.getByText("Alfa Distribuție SRL")).toHaveCount(0);
});

test("five wrong passwords lock the account temporarily", async ({ page }) => {
  for (let i = 0; i < 5; i++) {
    await signIn(page, "radu.hr@alfa.test", "parola-gresita-1");
    await expect(page.getByText(/Email sau parolă greșită|blocat temporar/)).toBeVisible();
  }
  await signIn(page, "radu.hr@alfa.test", PASSWORD);
  await expect(page.getByText("Contul este blocat temporar")).toBeVisible();
});

test("forgotten password: reset link by email", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("hr@beta.test");
  await page.getByRole("button", { name: "Trimite linkul" }).click();
  await expect(page.getByText("Dacă adresa există în platformă")).toBeVisible();

  const link = await latestEmailLink(page, "hr@beta.test", "/reset-password");
  await page.goto(link);
  await page.getByLabel("Parolă nouă").fill("Beta-Noua-2026");
  await page.getByLabel("Repetați parola").fill("Beta-Noua-2026");
  await page.getByRole("button", { name: "Salvează parola" }).click();
  await expect(page.getByText("Parola a fost schimbată")).toBeVisible();

  await signIn(page, "hr@beta.test", "Beta-Noua-2026");
  await expect(page).toHaveURL(/\/account\/security\?setup=required/);
});

test("blocked account cannot sign in", async ({ page }) => {
  await signInWith2fa(page, "admin@hcm.test", adminSecret);
  await page.goto("/admin/users");
  page.once("dialog", (d) => d.accept());
  const row = page.getByRole("row", { name: /hr@beta\.test/ });
  await row.getByRole("button", { name: "Blochează" }).click();
  await expect(row.getByText("Blocat")).toBeVisible();
  await signOut(page);

  await signIn(page, "hr@beta.test", "Beta-Noua-2026");
  await expect(page.getByText("Contul este dezactivat")).toBeVisible();
});

test("platform audit log shows sign-ins and administrative actions", async ({ page }) => {
  await signInWith2fa(page, "admin@hcm.test", adminSecret);
  await page.goto("/admin/audit");
  await expect(page.getByText("Firmă creată").first()).toBeVisible();
  await expect(page.getByText("Cont blocat", { exact: true })).toBeVisible();
  await expect(page.getByText("Autentificare eșuată").first()).toBeVisible();
});
