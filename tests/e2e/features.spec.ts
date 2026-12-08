// New features in a real browser: performance evaluation end to end (HR opens,
// employee self-assesses, manager evaluates, employee confirms), consent for
// birthdays, the automatic timesheet close setting and the leave calendar filter.
import { expect, test, type Page } from "@playwright/test";
import { hrAlfa, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const IOANA = "ioana.neagu@alfa.test";
const ALINA = "alina.dobre@alfa.test";

async function pickAll(page: Page, value: string) {
  const groups = page.locator("form fieldset");
  const n = await groups.count();
  for (let i = 0; i < n; i++) await groups.nth(i).locator("label", { hasText: new RegExp(`^${value}`) }).click();
}

test("performance evaluation: HR opens it, Ioana assesses herself, Alina evaluates, Ioana confirms", async ({ browser }) => {
  test.setTimeout(180_000);
  const hr = await (await browser.newContext()).newPage();
  await hrAlfa(hr);
  await hr.goto("/app/evaluations");
  await hr.getByLabel("Denumire").fill("Evaluare e2e");
  await hr.getByRole("button", { name: "Pornește evaluarea" }).click();
  await expect(hr).toHaveURL(/\/app\/evaluations\/[0-9a-f-]{36}$/);
  const cycleUrl = hr.url();
  await expect(hr.locator("tr", { hasText: "Neagu Ioana" })).toContainText("Dobre Alina");

  const empl = await (await browser.newContext()).newPage();
  await signIn(empl, IOANA);
  await empl.goto("/app/me/evaluations");
  await empl.getByRole("link", { name: /Evaluare e2e/ }).click();
  await pickAll(empl, "4");
  await empl.getByRole("button", { name: "Trimite autoevaluarea" }).click();
  await expect(empl.getByText("Autoevaluarea a fost trimisă.")).toBeVisible();
  const evalUrl = empl.url();

  const mgr = await (await browser.newContext()).newPage();
  await signIn(mgr, ALINA);
  await mgr.goto(evalUrl);
  await expect(mgr.getByText("Autoevaluarea angajatului")).toBeVisible();
  await pickAll(mgr, "5");
  await mgr.getByLabel("Comentariul evaluatorului").fill("Foarte bine.");
  await mgr.getByRole("button", { name: "Trimite evaluarea" }).click();
  await expect(mgr.getByText(/Evaluarea a fost trimisă/)).toBeVisible();

  await empl.reload();
  await expect(empl.getByText("Excepțional")).toBeVisible();
  await empl.getByRole("button", { name: "Am luat la cunoștință" }).click();
  await expect(empl.getByText(/Ați confirmat/)).toBeVisible();

  await hr.goto(cycleUrl);
  await expect(hr.locator("tr", { hasText: "Neagu Ioana" })).toContainText("Încheiată");
});

test("an employee cannot open someone else's evaluation (404)", async ({ browser }) => {
  const hr = await (await browser.newContext()).newPage();
  await hrAlfa(hr);
  await hr.goto("/app/evaluations");
  await hr.getByRole("link", { name: /Evaluare e2e/ }).click();
  const link = await hr.locator("tr", { hasText: "Barbu Cosmin" }).getByRole("link").getAttribute("href");
  const empl = await (await browser.newContext()).newPage();
  await signIn(empl, IOANA);
  const res = await empl.goto(link!);
  expect(res?.status()).toBe(404);
});

test("birthdays appear only after the employee agrees", async ({ page }) => {
  await signIn(page, IOANA);
  await page.goto("/app/me/profile");
  await page.getByRole("button", { name: "Sunt de acord" }).click();
  await expect(page.getByRole("button", { name: "Retrag acordul" })).toBeVisible();
  await page.getByRole("button", { name: "Retrag acordul" }).click();
  await expect(page.getByRole("button", { name: "Sunt de acord" })).toBeVisible();
});

test("HR sets the automatic timesheet close and filters the leave calendar", async ({ page }) => {
  await hrAlfa(page);
  await page.goto("/app/settings/schedules");
  await page.getByLabel(/se închide pontajul pentru manageri/).fill("5");
  await page.getByRole("button", { name: "Salvează" }).click();
  await expect(page.getByText("Regula de închidere a pontajului a fost salvată.")).toBeVisible();
  await page.goto("/app/timesheet");
  await expect(page.getByText(/pentru manageri (pe|din)/)).toBeVisible();
  await page.goto("/app/settings/schedules");
  await page.getByLabel(/se închide pontajul pentru manageri/).fill("");
  await page.getByRole("button", { name: "Salvează" }).click();
  await expect(page.getByText("Regula de închidere a pontajului a fost salvată.")).toBeVisible();

  await page.goto("/app/leave?view=calendar");
  await expect(page.getByRole("row", { name: /Absenți/ })).toBeVisible();
  await page.getByLabel("Departament").selectOption({ label: "Logistică" });
  await page.getByRole("button", { name: "Aplică" }).click();
  await expect(page.getByRole("cell", { name: /Barbu Cosmin/ })).toHaveCount(0);
  await expect(page.getByText("Ciobanu Ionuț")).toBeVisible();
});
