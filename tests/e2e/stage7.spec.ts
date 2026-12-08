// Stage 7 flows in a real browser: the employee reads a document to acknowledge
// (button only after every page and 30 seconds), HR sees the confirmation,
// alerts for HR and the manager, Excel reports, the customizable dashboard with
// its Excel export, the full company export – and what the employee may not open.
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import PizZip from "pizzip";
import { expect, test } from "@playwright/test";
import { hrAlfa, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const IOANA = "ioana.neagu@alfa.test";
const ALINA = "alina.dobre@alfa.test";

test("the employee reads the SSM instruction; the button waits for every page and 30 seconds", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, IOANA);
  await expect(page).toHaveURL(/\/app\/me$/);
  await expect(page.getByText(/documente de luat la cunoștință/).first()).toBeVisible();
  await page.goto("/app/me/documents");
  await page.getByRole("link", { name: "Instruire SSM periodică 2026" }).click();
  const button = page.getByRole("button", { name: "Am luat la cunoștință" });
  await expect(button).toBeDisabled();
  const progress = page.getByTestId("ack-progress");
  await expect(progress).toContainText("din 3");
  // look at every page
  for (let i = 1; i <= 3; i++) {
    await page.getByAltText(new RegExp(`pagina ${i} din 3`)).scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
  }
  await expect(progress).toContainText("Pagini parcurse: 3 din 3", { timeout: 20_000 });
  await expect(button).toBeEnabled({ timeout: 70_000 });
  await button.click();
  await expect(page.getByText(/Ați luat la cunoștință această versiune/)).toBeVisible();
});

test("HR sees who confirmed, the alerts and the manager sees only the team's alerts", async ({ page, browser }) => {
  await hrAlfa(page);
  await page.goto("/app/acknowledgements");
  await page.getByRole("link", { name: "Instruire SSM periodică 2026" }).click();
  await expect(page.getByRole("row", { name: /Neagu Ioana/ })).toContainText("Confirmat");

  await page.goto("/app/alerts");
  const alerts = page.getByTestId("alerts");
  await expect(alerts).toContainText("Sold CO negativ");
  await expect(alerts).toContainText("AA");
  await page.getByRole("link", { name: /Solduri CO negative/ }).click();
  await expect(alerts.getByRole("row")).toHaveCount(2);

  const ctx = await browser.newContext();
  const manager = await ctx.newPage();
  await signIn(manager, ALINA);
  await expect(manager).toHaveURL(/\/app/);
  await manager.goto("/app/team/alerts");
  await expect(manager.getByRole("heading", { name: "Alerte" })).toBeVisible();
  // her own alerts are marked; about the team: no identity documents, no salary details
  await expect(manager.getByText("Dobre Alina (dvs.)").first()).toBeVisible();
  const teamRows = manager.getByRole("row").filter({ hasNotText: "(dvs.)" });
  await expect(teamRows.filter({ hasText: "Actul de identitate" })).toHaveCount(0);
  await expect(teamRows.filter({ hasText: "salariu" })).toHaveCount(0);
  await ctx.close();
});

test("HR sets the alert thresholds; invalid values are refused and the change is logged", async ({ page }) => {
  await hrAlfa(page);
  await page.goto("/app/settings/alerts");
  await page.getByLabel("Apare cu câte zile înainte").nth(2).fill("20");
  await page.getByLabel("Devine urgentă cu câte zile înainte").nth(2).fill("25");
  await page.getByRole("button", { name: "Salvează pragurile" }).click();
  await expect(page.getByText("Pragul de urgență nu poate fi mai mare decât cel de apariție.")).toBeVisible();
  await page.getByLabel("Devine urgentă cu câte zile înainte").nth(2).fill("10");
  await page.getByRole("button", { name: "Salvează pragurile" }).click();
  await expect(page.getByText("Pragurile alertelor au fost salvate.")).toBeVisible();
  await page.goto("/app/alerts");
  await expect(page.getByText(/apar cu 20 de zile înainte de expirare și devin urgente cu 10 zile înainte/)).toBeVisible();
  // back to the defaults for the other tests
  await page.goto("/app/settings/alerts");
  await page.getByLabel("Apare cu câte zile înainte").nth(2).fill("60");
  await page.getByLabel("Devine urgentă cu câte zile înainte").nth(2).fill("30");
  await page.getByRole("button", { name: "Salvează pragurile" }).click();
  await expect(page.getByText("Pragurile alertelor au fost salvate.")).toBeVisible();
  await page.goto("/app/audit");
  await expect(page.getByText("Pragurile alertelor modificate").first()).toBeVisible();
});

test("HR downloads an Excel report and the export is in the audit log", async ({ page }) => {
  await hrAlfa(page);
  await page.goto("/app/reports");
  const card = page.getByTestId("report-active_register");
  const [download] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "Descarcă Excel" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^Registrul_angajatilor_activi_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(readFileSync(await download.path())).buffer as ArrayBuffer);
  const ws = wb.worksheets[0];
  expect(ws.getCell("A1").value).toBe("Alfa Distribuție SRL");
  expect(ws.getCell("B5").value).toBe("Nume și prenume");
  expect(ws.rowCount).toBeGreaterThan(20);
  await page.goto("/app/audit");
  await expect(page.getByText("Raport exportat în Excel").first()).toBeVisible();
});

test("HR customizes the dashboard: chooses elements, order and chart type, and exports an element", async ({ page }) => {
  await hrAlfa(page);
  await page.goto("/app/dashboard/customize");
  // keep only three elements
  const rows = page.locator("[data-testid^=row-]");
  const count = await rows.count();
  for (let i = 0; i < count; i++) {
    const box = rows.nth(i).getByRole("checkbox");
    if (await box.isChecked()) await box.uncheck();
  }
  await page.getByTestId("row-age").getByRole("checkbox").check();
  await page.getByTestId("row-age").getByLabel(/Tip de grafic/).selectOption("pie");
  await page.getByTestId("row-headcount").getByRole("checkbox").check();
  await page.getByTestId("row-alerts").getByRole("checkbox").check();
  // headcount first: move it up until it is at the top
  for (let i = 0; i < 20; i++) {
    const up = page.getByRole("button", { name: "Mută mai sus: Angajați activi" });
    if (await up.isDisabled()) break;
    await up.click();
  }
  await page.getByRole("button", { name: "Salvează panoul meu" }).click();
  await page.waitForURL(/\/app$/);
  const widgets = page.locator("[data-testid^=widget-]");
  await expect(widgets).toHaveCount(3);
  await expect(widgets.first()).toHaveAttribute("data-testid", "widget-headcount");
  await expect(page.getByTestId("widget-age").getByRole("img", { name: "Vârstă" })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("widget-age").getByRole("link", { name: "Excel" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^Panou_HR_Varsta_.*\.xlsx$/);

  await page.getByRole("link", { name: "Ultimele 12 luni" }).click();
  await expect(page.getByRole("link", { name: "Ultimele 12 luni" })).toHaveAttribute("aria-current", "page");
});

test("HR downloads the full company export", async ({ page }) => {
  test.setTimeout(120_000);
  await hrAlfa(page);
  await page.goto("/app/settings/export");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("company-export").click()]);
  expect(download.suggestedFilename()).toMatch(/^Export_Alfa_Distributie_SRL_.*\.zip$/);
  const zip = new PizZip(readFileSync(await download.path()));
  const names = Object.keys(zip.files);
  expect(names).toContain("Angajati_structura_import.xlsx");
  expect(names.some((n) => n.startsWith("Documente/Nistor_Vasile"))).toBe(true);
  expect(names.some((n) => /Beta/.test(n))).toBe(false);
});

test("the employee cannot open reports, alerts, the dashboard export or the company export", async ({ page }) => {
  await signIn(page, IOANA);
  await expect(page).toHaveURL(/\/app\/me$/);
  for (const url of ["/app/reports/active_register", "/app/dashboard/export/headcount", "/app/settings/export/download"]) {
    const res = await page.request.get(url);
    expect(res.status(), url).toBe(403);
  }
  for (const url of ["/app/reports", "/app/alerts", "/app/dashboard/customize", "/app/settings/alerts"]) {
    await page.goto(url);
    await expect(page.getByText("Acces interzis")).toBeVisible();
  }
});
