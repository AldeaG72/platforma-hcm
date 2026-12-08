// Stage 6 flows in a real browser: the payroll provider downloads the month's
// package and uploads the statement; HR returns it, the provider corrects it,
// HR approves and downloads the bank file; payslips matched by employee number
// and published; document requests through both routes; what each role may not
// open – and isolation between companies. The month was validated in stage 5.
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import PizZip from "pizzip";
import { Pool } from "pg";
import { expect, test, type Page } from "@playwright/test";
import { e2eEnv } from "../../playwright.config";
import { hrAlfa, setUpSecondFactor, signIn, signInWith2fa } from "./helpers";

test.describe.configure({ mode: "serial" });

const IOANA = "ioana.neagu@alfa.test";
const PROVIDER = "contabil@gamma.test";

async function query<T extends object>(sql: string, params: unknown[] = []): Promise<T[]> {
  const pool = new Pool({ connectionString: e2eEnv.DATABASE_OWNER_URL });
  try {
    return (await pool.query<T>(sql, params)).rows;
  } finally {
    await pool.end();
  }
}

function previousMonth(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}
const MONTH = previousMonth();

let providerSecret = "";
let alfaId = "";
let betaId = "";

async function asProvider(page: Page) {
  if (!providerSecret) {
    await signIn(page, PROVIDER);
    providerSecret = await setUpSecondFactor(page);
  } else await signInWith2fa(page, PROVIDER, providerSecret);
}

const PDF = (text: string) => Buffer.from(`%PDF-1.4\n% ${text} (fictiv)\n%%EOF\n`);

/** Fills the downloaded template: every row computed; with `wrongNet`, the first row's net is off. */
async function fillStatement(template: Buffer, wrongNet: boolean): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(template as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  const header = (ws.getRow(1).values as unknown[]).map((v) => String(v ?? ""));
  const col = (name: string) => header.indexOf(name);
  ws.spliceRows(2, 1); // the example row
  let first = true;
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const base = Number(row.getCell(col("Salariu de bază")).value);
    const gross = base;
    const cas = Math.round(gross * 0.25 * 100) / 100;
    const cass = Math.round(gross * 0.1 * 100) / 100;
    const tax = Math.round((gross - cas - cass) * 0.1 * 100) / 100;
    const net = Math.round((gross - cas - cass - tax) * 100) / 100;
    const cam = Math.round(gross * 0.0225 * 100) / 100;
    const set = (h: string, v: number) => (row.getCell(col(h)).value = v);
    set("Zile lucrătoare", 20);
    set("Zile lucrate", 20);
    set("Ore lucrate", 160);
    set("Venit brut", gross);
    set("CAS", cas);
    set("CASS", cass);
    set("Impozit", tax);
    // A wrong net that the rest de plată follows: only the first sum check fails.
    const shownNet = wrongNet && first ? net + 100 : net;
    set("Salariu net", shownNet);
    set("Rețineri", 0);
    set("Rest de plată", shownNet);
    set("CAM", cam);
    set("Cost total", Math.round((gross + cam) * 100) / 100);
    first = false;
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

let template: Buffer = Buffer.alloc(0);

test("the provider sets up 2FA, sees its clients and downloads the month's package and template", async ({ page }) => {
  [{ id: alfaId }] = await query<{ id: string }>("select id from company where name like 'Alfa%'");
  [{ id: betaId }] = await query<{ id: string }>("select id from company where name like 'Beta%'");
  await asProvider(page);
  await page.goto("/provider");
  await expect(page.getByRole("heading", { name: "Clienții mei" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Alfa Distribuție SRL" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Beta Servicii IT SRL" })).toBeVisible();

  await page.goto(`/provider/${alfaId}?month=${MONTH}`);
  await expect(page.getByRole("heading", { name: "Alfa Distribuție SRL" })).toBeVisible();
  const pkg = page.waitForEvent("download");
  await page.getByRole("link", { name: "Descarcă pachetul (ZIP)" }).click();
  const d = await pkg;
  expect(d.suggestedFilename()).toMatch(/^Pachet_.*\.zip$/);
  const zip = new PizZip(readFileSync(await d.path()));
  const names = Object.keys(zip.files);
  expect(names.some((n) => n.startsWith("01_Pontaj_clasic"))).toBe(true);
  expect(names.some((n) => n.startsWith("03_Tichete_de_masa"))).toBe(true);

  const tpl = page.waitForEvent("download");
  await page.getByRole("link", { name: "Descarcă modelul statului" }).click();
  template = readFileSync(await (await tpl).path());
  const [{ status }] = await query<{ status: string }>("select status from payroll_month where company_id = $1 and month = $2", [alfaId, MONTH]);
  expect(status).toBe("downloaded");
});

test("the provider uploads a statement with a sum error; HR sees the difference and returns it", async ({ page, browser }) => {
  await asProvider(page);
  await page.goto(`/provider/${alfaId}?month=${MONTH}`);
  await page.getByLabel("Fișierul statului (.xlsx)").setInputFiles({ name: "stat.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: await fillStatement(template, true) });
  await page.getByRole("button", { name: "Încarcă statul" }).click();
  await expect(page.getByText(/Statul a fost încărcat\. HR vede 1 diferență/)).toBeVisible();

  const ctx = await browser.newContext();
  const hr = await ctx.newPage();
  await hrAlfa(hr);
  await hr.goto(`/app/payroll?month=${MONTH}`);
  await expect(hr.getByText("1 diferență de verificat înainte de aprobare:")).toBeVisible();
  await expect(hr.getByText(/Brut − CAS − CASS − impozit/)).toBeVisible();
  await hr.getByLabel("Ce trebuie corectat *").fill("Salariul net al primului rând nu se leagă (test).");
  await hr.getByRole("button", { name: "Returnează furnizorului" }).click();
  await expect(hr.getByText("3. Stat returnat furnizorului").first()).toBeVisible();
  await ctx.close();

  await page.reload();
  await expect(page.getByText("Salariul net al primului rând nu se leagă (test).")).toBeVisible();
});

test("the provider uploads the corrected statement; HR approves it and downloads the bank file", async ({ page, browser }) => {
  await asProvider(page);
  await page.goto(`/provider/${alfaId}?month=${MONTH}`);
  await page.getByLabel("Fișierul statului (.xlsx)").setInputFiles({ name: "stat-corectat.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: await fillStatement(template, false) });
  await page.getByRole("button", { name: "Încarcă un stat corectat" }).click();
  await expect(page.getByText("Statul a fost încărcat, fără diferențe. Așteaptă aprobarea HR.")).toBeVisible();

  const ctx = await browser.newContext();
  const hr = await ctx.newPage();
  await hrAlfa(hr);
  await hr.goto(`/app/payroll?month=${MONTH}`);
  await expect(hr.getByText(/Verificările au trecut/)).toBeVisible();
  await hr.getByRole("button", { name: "Aprobă statul" }).click();
  await expect(hr.getByText(/Statul a fost aprobat de HR/)).toBeVisible();
  const bank = hr.waitForEvent("download");
  await hr.getByRole("button", { name: "Descarcă fișierul de plată" }).click();
  const b = await bank;
  expect(b.suggestedFilename()).toBe(`Plata_salarii_${MONTH}.csv`);
  const csv = readFileSync(await b.path(), "utf8");
  expect(csv.split("\n")[0]).toContain("IBAN");
  await ctx.close();

  // Approved means final: the provider can no longer upload.
  await page.reload();
  await expect(page.getByRole("button", { name: /Încarcă (un stat corectat|statul)/ })).toHaveCount(0);
});

test("payslips are matched by employee number, published, and the employee sees hers", async ({ page, browser }) => {
  const [ioana] = await query<{ employee_no: string }>(
    "select c.employee_no from contract c join person p on p.id = c.person_id where p.company_id = $1 and p.last_name = 'Neagu' and p.first_name = 'Ioana' and c.status <> 'terminated'",
    [alfaId],
  );
  await asProvider(page);
  await page.goto(`/provider/${alfaId}?month=${MONTH}`);
  const zip = new PizZip();
  zip.file(`${ioana.employee_no}_Neagu.pdf`, PDF("fluturas Ioana"));
  zip.file("necunoscut.pdf", PDF("fara marca"));
  await page.getByLabel("Fișierele").setInputFiles({ name: "fluturasi.zip", mimeType: "application/zip", buffer: zip.generate({ type: "nodebuffer" }) as Buffer });
  await page.getByRole("button", { name: "Încarcă și potrivește" }).click();
  await expect(page.getByText("1 fișier potrivit. Verificați lista și apăsați „Publică”.")).toBeVisible();
  await expect(page.getByText("necunoscut.pdf: nu se potrivește cu nicio marcă (rămâne nepublicat)")).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Publică fișierele potrivite (1)" }).click();
  await expect(page.getByText("Publicate în luna aceasta: 1 fluturași")).toBeVisible();

  const ctx = await browser.newContext();
  const emp = await ctx.newPage();
  await signIn(emp, IOANA);
  await expect(emp).toHaveURL(/\/app\/me$/);
  await emp.goto("/app/me/documents");
  await expect(emp.getByRole("heading", { name: "Fluturași de salariu" })).toBeVisible();
  const row = emp.getByRole("row").filter({ hasText: /Fluturaș/ });
  const dl = emp.waitForEvent("download");
  await row.getByRole("link", { name: "Descarcă" }).first().click();
  expect((await dl).suggestedFilename()).toMatch(/\.pdf$/);
  await ctx.close();
});

test("outsourcing route: employee asks, HR validates, the provider prepares, HR finalizes", async ({ page, browser }) => {
  await signIn(page, IOANA);
  await expect(page).toHaveURL(/\/app\/me$/);
  await page.goto("/app/me/document-requests");
  await page.getByLabel(/^Documentul/).selectOption({ label: "Adeverință de venit" });
  await page.getByLabel("Scopul (unde vă trebuie)").fill("Pentru bancă (test)");
  // An income certificate needs the period.
  await page.getByRole("button", { name: "Trimite solicitarea" }).click();
  await expect(page.getByText("Alegeți perioada.")).toBeVisible();
  await page.getByLabel("Perioada: de la").fill(`${MONTH}-01`);
  await page.getByLabel("până la").fill(`${MONTH}-28`);
  await page.getByRole("button", { name: "Trimite solicitarea" }).click();
  await expect(page.getByText("Solicitarea a fost trimisă la HR.")).toBeVisible();
  const [{ id }] = await query<{ id: string }>("select r.id from document_request r join document_request_type t on t.id = r.type_id where r.purpose = 'Pentru bancă (test)'");

  const hrCtx = await browser.newContext();
  const hr = await hrCtx.newPage();
  await hrAlfa(hr);
  await hr.goto("/app/requests");
  await hr.getByRole("link", { name: /Adeverință de venit\s*Neagu Ioana/ }).first().click();
  await expect(hr).toHaveURL(new RegExp(`/app/requests/${id}`));
  await hr.getByRole("button", { name: "Validează și trimite la furnizor" }).click();
  await expect(hr.getByText("Furnizorul payroll pregătește documentul.", { exact: false })).toBeVisible();

  const pCtx = await browser.newContext();
  const prov = await pCtx.newPage();
  await asProvider(prov);
  await prov.goto(`/provider/${alfaId}/requests`);
  await prov.getByRole("link", { name: "Adeverință de venit" }).first().click();
  await prov.goto(`/provider/${alfaId}/requests/${id}`);
  await prov.getByLabel("Fișier (PDF, DOCX)").setInputFiles({ name: "adeverinta-venit.pdf", mimeType: "application/pdf", buffer: PDF("adeverinta venit") });
  await prov.getByRole("button", { name: "Trimite la HR" }).click();
  await expect(prov.getByRole("link", { name: "Descarcă documentul" })).toBeVisible();
  await pCtx.close();

  await hr.reload();
  await hr.getByRole("button", { name: "Documentul este corect" }).click();
  await expect(hr.getByLabel("Număr în registrul de adeverințe *")).toBeVisible();
  await hr.getByLabel("Documentul semnat (PDF sau imagine) *").setInputFiles({ name: "adeverinta-semnata.pdf", mimeType: "application/pdf", buffer: PDF("adeverinta semnata") });
  await hr.getByRole("button", { name: "Finalizează și publică" }).click();
  await expect(hr.getByText("Solicitarea este finalizată; documentul este în contul angajatului.")).toBeVisible();
  await hrCtx.close();

  await page.reload();
  await expect(page.getByText(/Gata, nr\. \d+/)).toBeVisible();
  await page.goto("/app/me/documents");
  await expect(page.getByText(/Adeverință de venit nr\. \d+/)).toBeVisible();
});

test("HR-only route: HR generates the certificate from the template and finalizes it", async ({ page }) => {
  await hrAlfa(page);
  await page.goto("/app/requests");
  await page.getByRole("link", { name: /Adeverință de salariat\s*Neagu Ioana/ }).first().click();
  await page.getByRole("button", { name: "Validează", exact: true }).click();
  await page.getByRole("button", { name: "Generează adeverința" }).click();
  await expect(page.getByRole("link", { name: "Descarcă Word" }).first()).toBeVisible();
  await page.getByLabel("Documentul semnat (PDF sau imagine) *").setInputFiles({ name: "adeverinta-salariat.pdf", mimeType: "application/pdf", buffer: PDF("adeverinta salariat") });
  await page.getByRole("button", { name: "Finalizează și publică" }).click();
  await expect(page.getByText("Solicitarea este finalizată; documentul este în contul angajatului.")).toBeVisible();
  const [{ register_no }] = await query<{ register_no: string }>(
    "select r.register_no from document_request r join document_request_type t on t.id = r.type_id where t.key = 'employee' and r.status = 'done'",
  );
  expect(Number(register_no)).toBeGreaterThan(0);
});

test("the employee cannot open payroll or HR requests; the provider only sees its clients", async ({ page, browser }) => {
  await signIn(page, IOANA);
  await expect(page).toHaveURL(/\/app\/me$/);
  for (const url of ["/app/payroll", "/app/requests", "/provider", `/provider/${alfaId}`]) {
    await page.goto(url);
    await expect(page.getByText("Acces interzis")).toBeVisible();
  }
  expect((await page.request.get(`/app/payroll/package?month=${MONTH}`)).status()).toBeGreaterThanOrEqual(400);
  expect((await page.request.get(`/provider/${alfaId}/package?month=${MONTH}`)).status()).toBeGreaterThanOrEqual(400);

  // Beta stops being a client: the provider loses it at once, on pages and downloads.
  await query("delete from payroll_provider_client where company_id = $1", [betaId]);
  const ctx = await browser.newContext();
  const prov = await ctx.newPage();
  await asProvider(prov);
  await prov.goto("/provider");
  await expect(prov.getByRole("link", { name: "Beta Servicii IT SRL" })).toHaveCount(0);
  await prov.goto(`/provider/${betaId}`);
  await expect(prov.getByText("Acces interzis")).toBeVisible();
  expect((await prov.request.get(`/provider/${betaId}/template?month=${MONTH}`)).status()).toBe(403);
  // The provider is not HR: the HR payroll screen and bank file stay closed.
  await prov.goto("/app/payroll");
  await expect(prov.getByText("Acces interzis")).toBeVisible();
  expect((await prov.request.get(`/app/payroll/bank?month=${MONTH}&format=generic_csv`)).status()).toBeGreaterThanOrEqual(400);
  await ctx.close();
});

test("HR of Alfa cannot open a Beta request or its files", async ({ page }) => {
  const [c] = await query<{ id: string; person_id: string }>("select c.id, c.person_id from contract c where c.company_id = $1 limit 1", [betaId]);
  const [t] = await query<{ id: string }>("insert into document_request_type (company_id, key, name, route) values ($1, 'income', 'Adeverință de venit', 'outsourcing') returning id", [betaId]);
  const [req] = await query<{ id: string }>(
    "insert into document_request (company_id, person_id, contract_id, type_id, purpose, created_by_name) values ($1, $2, $3, $4, 'Beta (test)', 'Angajat Beta') returning id",
    [betaId, c.person_id, c.id, t.id],
  );
  await hrAlfa(page);
  await page.goto(`/app/requests/${req.id}`);
  await expect(page.getByText("Pagina nu există")).toBeVisible();
  expect((await page.request.get(`/app/requests/${req.id}/file`)).status()).toBe(404);
  await page.goto("/app/requests");
  await expect(page.getByText("Beta (test)")).toHaveCount(0);
});
