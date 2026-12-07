// Stage 5 flows in a real browser: the manager fills in absences and overtime in
// "Ore și absențe", HR checks and validates the month, corrections after validation;
// monthly variables by hand and from Excel, the bonus decision; schedule patterns;
// what the employee may not open – and isolation between companies.
import ExcelJS from "exceljs";
import { Pool } from "pg";
import { expect, test } from "@playwright/test";
import { e2eEnv } from "../../playwright.config";
import { hrAlfa, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const IOANA = "ioana.neagu@alfa.test";
const ALINA = "alina.dobre@alfa.test";

async function query<T extends object>(sql: string, params: unknown[] = []): Promise<T[]> {
  const pool = new Pool({ connectionString: e2eEnv.DATABASE_OWNER_URL });
  try {
    return (await pool.query<T>(sql, params)).rows;
  } finally {
    await pool.end();
  }
}

/** The previous month (validated in these tests, so the current month stays open). */
function previousMonth(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}
const MONTH = previousMonth();

/** Day numbers of two weekdays in the middle of the month. */
function midWeekdays(month: string): [number, number] {
  const out: number[] = [];
  for (let n = 10; out.length < 2; n++) {
    const wd = new Date(`${month}-${String(n).padStart(2, "0")}T00:00:00Z`).getUTCDay();
    if (wd >= 2 && wd <= 4) out.push(n);
  }
  return [out[0], out[1]];
}
const [DAY_NE, DAY_OT] = midWeekdays(MONTH);

let editPath = "";

test("manager records an unexcused absence and overtime in Ore și absențe", async ({ page }) => {
  await signIn(page, ALINA);
  await expect(page).toHaveURL(/\/app/);
  await page.goto(`/app/team/hours?month=${MONTH}`);
  await expect(page.getByRole("heading", { name: "Ore și absențe" })).toBeVisible();
  await page.getByRole("link", { name: "Lungu Adriana" }).click();
  await expect(page.getByRole("heading", { name: "Lungu Adriana" })).toBeVisible();
  editPath = new URL(page.url()).pathname;

  // The manager does not type worked hours: those come from the schedule.
  await expect(page.getByLabel(`Ore lucrate ziua ${DAY_NE}`)).toHaveCount(0);
  await page.getByLabel(`Cod ziua ${DAY_NE}`).selectOption("NE");
  await page.getByLabel(`Ore suplimentare ziua ${DAY_OT}`, { exact: true }).fill("2");
  await page.getByRole("button", { name: "Salvează pontajul" }).click();
  await expect(page.getByText("Pontajul a fost salvat (2 zile modificate).")).toBeVisible();
  await expect(page.getByText("Istoric modificări")).toBeVisible();
  await expect(page.getByText("Alina Dobre").first()).toBeVisible();
});

test("employee cannot open the timesheet, the variables or another person's month", async ({ page }) => {
  await signIn(page, IOANA);
  await expect(page).toHaveURL(/\/app\/me$/);
  for (const url of ["/app/timesheet", "/app/variables", "/app/settings/variables", editPath]) {
    await page.goto(url);
    await expect(page.getByText("Acces interzis")).toBeVisible();
  }
  const res = await page.request.get(`/app/timesheet/export?month=${MONTH}&format=meal_tickets`);
  expect(res.status()).toBeGreaterThanOrEqual(400);
});

test("HR sees the manager's entries, exports and validates the month", async ({ page }) => {
  await hrAlfa(page);
  await page.goto(`/app/timesheet?month=${MONTH}`);
  await expect(page.getByRole("heading", { name: "Pontaj", exact: true })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "Lungu Adriana" });
  await expect(row.getByText("NE", { exact: true })).toBeVisible();
  await expect(row.getByText("+2")).toBeVisible();

  const excel = page.waitForEvent("download");
  await page.getByRole("link", { name: "Excel" }).first().click();
  expect((await excel).suggestedFilename()).toMatch(/\.xlsx$/);

  await page.getByRole("button", { name: "Validează pontajul lunii" }).click();
  // Individual schedules without a plan are reported first.
  await expect(page.getByText("Verificați înainte de validare:")).toBeVisible();
  await page.getByRole("button", { name: "Validez totuși" }).click();
  // The validation form is replaced by the validated status.
  await expect(page.getByText("Validat de HR", { exact: true }).first()).toBeVisible();
});

test("after validation the manager is locked out and HR corrects with a reason", async ({ page, browser }) => {
  await signIn(page, ALINA);
  await expect(page).toHaveURL(/\/app/);
  await page.goto(editPath);
  await expect(page.getByText("Pontajul lunii a fost validat de HR. Pentru corecturi, contactați departamentul HR.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvează pontajul" })).toHaveCount(0);

  const ctx = await browser.newContext();
  const hr = await ctx.newPage();
  await hrAlfa(hr);
  await hr.goto(editPath);
  await hr.getByLabel(`Cod ziua ${DAY_NE}`).selectOption("worked");
  await hr.getByLabel(/^Motivul corecturii/).fill("Absența a fost justificată ulterior (test).");
  await hr.getByRole("button", { name: "Salvează pontajul" }).click();
  await expect(hr.getByText("Pontajul a fost salvat (1 zi modificată).")).toBeVisible();
  await hr.goto(`/app/timesheet?month=${MONTH}`);
  await expect(hr.getByText("Absența a fost justificată ulterior (test).")).toBeVisible();
  await ctx.close();
});

test("HR adds a variable, imports the Excel template and downloads the bonus decision", async ({ page }) => {
  await hrAlfa(page);
  await page.goto("/app/variables");
  await expect(page.getByRole("heading", { name: "Variabilele lunii" })).toBeVisible();
  const option = await page.locator('select[name="contractId"] option', { hasText: "Tudor Cristian" }).first().getAttribute("value");
  await page.getByLabel(/^Angajat/).selectOption(option!);
  await page.getByLabel(/^Tip/).first().selectOption({ label: "Primă" });
  await page.getByLabel(/^Sumă/).fill("300");
  await page.getByRole("button", { name: "Adaugă", exact: true }).click();
  await expect(page.getByText("Variabila a fost adăugată.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Tudor Cristian" })).toContainText("300,00");

  // Fill in the downloaded template and import it.
  const tpl = await page.request.get("/app/variables/template");
  expect(tpl.status()).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await tpl.body()) as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  const [lungu] = await query<{ employee_no: string }>("select c.employee_no from contract c join person p on p.id = c.person_id where p.last_name = 'Lungu' and p.first_name = 'Adriana'");
  ws.getCell("A2").value = null; // the example row
  ws.getCell("F2").value = null;
  ws.getCell("B2").value = lungu.employee_no;
  ws.getCell("C2").value = "Lungu Adriana";
  ws.getCell("D2").value = "Bonus de performanță";
  ws.getCell("E2").value = 450;
  const file = Buffer.from(await wb.xlsx.writeBuffer());
  await page.getByLabel("Fișierul Excel completat").setInputFiles({ name: "variabile.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: file });
  await page.getByRole("button", { name: "Importă" }).click();
  await expect(page.getByText("Au fost importate 1 rând.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Lungu Adriana" })).toContainText("450,00");

  await page.getByLabel(/^Numărul deciziei/).fill("77");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Generează decizia (Word)" }).click();
  expect((await dl).suggestedFilename()).toMatch(/^Decizie_prima_\d{4}-\d{2}_nr_77\.docx$/);
});

test("HR sets the weekdays of a fixed schedule", async ({ page }) => {
  await hrAlfa(page);
  await page.goto("/app/settings/schedules");
  const row = page.getByRole("row").filter({ hasText: "L–V 9–17" });
  await row.getByText("Modifică modelul").click();
  await row.getByLabel("S", { exact: true }).check();
  await row.getByRole("button", { name: /Salvează/ }).click();
  await expect(page.getByText("Modelul programului a fost salvat.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "L–V 9–17" })).toContainText("Zile: L, Ma, Mi, J, V, S");
  // Put it back: the other tests count Monday–Friday.
  const again = page.getByRole("row").filter({ hasText: "L–V 9–17" });
  // The details may still be open after saving.
  if (!(await again.getByLabel("S", { exact: true }).isVisible())) await again.getByText("Modifică modelul").click();
  await again.getByLabel("S", { exact: true }).uncheck();
  await again.getByRole("button", { name: /Salvează/ }).click();
  await expect(page.getByText("Modelul programului a fost salvat.")).toBeVisible();
});

test("HR of Alfa cannot open the timesheet month of a Beta contract", async ({ page }) => {
  const [c] = await query<{ id: string }>("select c.id from contract c join company k on k.id = c.company_id where k.name = 'Beta Servicii IT SRL' limit 1");
  await hrAlfa(page);
  const res = await page.goto(`/app/timesheet/${MONTH}/${c.id}`);
  expect(res?.status()).toBe(404);
  const exp = await page.request.get(`/app/timesheet/export?month=${MONTH}&format=attendance&contract=${c.id}`);
  expect(exp.status()).toBeGreaterThanOrEqual(400);
});
