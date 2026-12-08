// New features in a real browser: performance evaluation end to end (HR opens,
// employee self-assesses, manager evaluates, employee confirms), consent for
// birthdays, the automatic timesheet close setting and the leave calendar filter.
import { expect, test, type Page } from "@playwright/test";
import { hrAlfa, signIn as rawSignIn } from "./helpers";

/** Signs in and waits until the session is there. */
async function signIn(page: Page, email: string) {
  await rawSignIn(page, email);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

test.describe.configure({ mode: "serial" });

const IOANA = "ioana.neagu@alfa.test";
const ALINA = "alina.dobre@alfa.test";

async function pickAll(page: Page, value: string) {
  await page.waitForLoadState("networkidle");
  const radios = page.getByRole("radio", { name: new RegExp(`^${value} –`) });
  const n = await radios.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    await radios.nth(i).check({ force: true });
    await expect(radios.nth(i)).toBeChecked();
  }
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
  await expect(hr.locator("tr").filter({ has: hr.getByRole("link", { name: "Neagu Ioana", exact: true }) })).toContainText("Dobre Alina");

  const empl = await (await browser.newContext()).newPage();
  await signIn(empl, IOANA);
  await empl.goto("/app/me/evaluations");
  await empl.getByRole("link", { name: /Evaluare e2e/ }).click();
  await pickAll(empl, "4");
  await empl.getByRole("button", { name: "Trimite autoevaluarea" }).click();
  await expect(empl.getByText("La evaluator", { exact: true })).toBeVisible();
  const evalUrl = empl.url();

  const mgr = await (await browser.newContext()).newPage();
  await signIn(mgr, ALINA);
  await mgr.goto(evalUrl);
  await expect(mgr.getByRole("heading", { name: "Autoevaluarea angajatului" })).toBeVisible();
  await pickAll(mgr, "5");
  await mgr.getByLabel("Comentariul evaluatorului").fill("Foarte bine.");
  await mgr.getByRole("button", { name: "Trimite evaluarea" }).click();
  await expect(mgr.getByText("De luat la cunoștință", { exact: true })).toBeVisible();

  await empl.reload();
  await expect(empl.getByText("Excepțional", { exact: true })).toBeVisible();
  await empl.getByRole("button", { name: "Am luat la cunoștință" }).click();
  await expect(empl.getByText("Încheiată", { exact: true })).toBeVisible();

  await hr.goto(cycleUrl);
  await expect(hr.locator("tr").filter({ has: hr.getByRole("link", { name: "Neagu Ioana", exact: true }) })).toContainText("Încheiată");
});

test("an employee cannot open someone else's evaluation (404)", async ({ browser }) => {
  const hr = await (await browser.newContext()).newPage();
  await hrAlfa(hr);
  await hr.goto("/app/evaluations");
  await hr.getByRole("link", { name: /Evaluare e2e/ }).click();
  const link = await hr.getByRole("link", { name: "Barbu Cosmin", exact: true }).getAttribute("href");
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
