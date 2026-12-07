// Stage 3 flows in a real browser: documents generated from templates (what is
// missing, generation, download, signed copy), addendum, suspension and
// resumption, termination with liquidation, registers – and isolation.
import { Pool } from "pg";
import { expect, test, type Page } from "@playwright/test";
import { e2eEnv } from "../../playwright.config";
import { hrAlfa } from "./helpers";

test.describe.configure({ mode: "serial" });

async function openContract(page: Page, name: string) {
  await page.goto(`/app/employees?q=${encodeURIComponent(name.split(" ")[0])}&status=all`);
  await page.getByRole("link", { name }).first().click();
  await page.getByRole("navigation", { name: "Fișa angajatului" }).getByRole("link", { name: "Contract", exact: true }).click();
}

test("contract: what is missing is listed, then it is generated, downloaded and filed signed", async ({ page }) => {
  // The domicile is required by the contract template: take it out to see the check.
  const pool = new Pool({ connectionString: e2eEnv.DATABASE_OWNER_URL });
  await pool.query("update person set domicile_address = null where last_name = 'Barbu' and first_name = 'Cosmin'");
  await pool.end();

  await hrAlfa(page);
  await openContract(page, "Barbu Cosmin");
  await page.getByRole("link", { name: "Generează contractul individual de muncă" }).click();
  await expect(page.getByRole("heading", { name: "Contract individual de muncă" })).toBeVisible();
  await expect(page.getByText("Lipsesc date obligatorii pentru acest model:")).toBeVisible();
  await expect(page.getByText("Domiciliul angajatului")).toBeVisible();
  await expect(page.getByRole("button", { name: "Generează documentul" })).toHaveCount(0);
  const generateUrl = page.url();

  await page.getByRole("link", { name: "fișa angajatului" }).click();
  await page.getByLabel(/^Domiciliu/).fill("Ploiești, Str. Fictivă nr. 7");
  await page.getByRole("button", { name: "Salvează datele personale" }).click();
  await expect(page.getByText("Datele personale au fost salvate.")).toBeVisible();

  await page.goto(generateUrl);
  await expect(page.getByText("Lipsesc date obligatorii pentru acest model:")).toHaveCount(0);
  await page.getByLabel(/^Denumirea ocupației în COR/).fill("Agent comercial");
  await page.getByRole("button", { name: "Generează documentul" }).click();
  await expect(page.getByText("Documentul a fost generat.")).toBeVisible();
  await expect(page.locator(".document-preview")).toContainText("CONTRACT INDIVIDUAL DE MUNCĂ");
  await expect(page.locator(".document-preview")).toContainText("Barbu Cosmin");
  await expect(page.locator(".document-preview")).not.toContainText("{{");

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Word" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.docx$/);
  await page.reload();
  await expect(page.getByText("Așteaptă copia semnată")).toBeVisible();

  await page.getByLabel("Scan (PDF, JPG sau PNG)").setInputFiles({ name: "cim-semnat.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% semnat\n%%EOF\n") });
  await page.getByRole("button", { name: "Încarcă copia semnată" }).click();
  // The form is replaced by the link to the scan, filed in the employee's documents.
  await expect(page.getByRole("link", { name: "Deschide copia semnată" })).toBeVisible();
  await expect(page.getByText("Semnat", { exact: true })).toBeVisible();

  await page.goto("/app/documents?view=all");
  await expect(page.getByRole("link", { name: /Contract individual de muncă/ }).first()).toBeVisible();
});

test("addendum: the scheduled raise of the seeded employee becomes AA with only the salary clause", async ({ page }) => {
  await hrAlfa(page);
  await openContract(page, "Dobre Alina");
  await page.getByRole("link", { name: /^Generează AA\d+$/ }).first().click();
  await expect(page.getByRole("heading", { name: /Act adițional/ })).toBeVisible();
  await expect(page.getByText("Lipsesc date obligatorii pentru acest model:")).toHaveCount(0);
  await page.getByRole("button", { name: "Generează documentul" }).click();
  await expect(page.getByText("Documentul a fost generat.")).toBeVisible();
  const preview = page.locator(".document-preview");
  await expect(preview).toContainText("ACT ADIȚIONAL nr.");
  await expect(preview).toContainText("„Salariul”");
  await expect(preview).toContainText("9.200");
  await expect(preview).not.toContainText("Felul muncii");
});

test("suspension and resumption: both decisions can be generated", async ({ page }) => {
  await hrAlfa(page);
  await openContract(page, "Iordache Florin");
  await page.getByRole("link", { name: "Suspendă contractul" }).click();
  await page.getByLabel(/^Tip suspendare/).selectOption({ label: "Concediu pentru formare profesională" });
  await page.getByLabel(/^Prima zi de suspendare/).fill("2031-03-02");
  await page.getByLabel(/^Ultima zi/).fill("2031-03-13");
  await page.getByRole("button", { name: "Salvează suspendarea" }).click();
  await expect(page.getByText("Suspendarea a fost înregistrată.")).toBeVisible();
  await expect(page.getByText("02.03.2031 – 13.03.2031")).toBeVisible();
  await expect(page.getByText("Programată")).toBeVisible();

  // Overlapping suspension is refused.
  await page.getByRole("link", { name: "Suspendă contractul" }).click();
  await page.getByLabel(/^Tip suspendare/).selectOption({ label: "Concediu fără plată" });
  await page.getByLabel(/^Prima zi de suspendare/).fill("2031-03-10");
  await page.getByRole("button", { name: "Salvează suspendarea" }).click();
  await expect(page.getByText("Există deja o suspendare în această perioadă.")).toBeVisible();

  await openContract(page, "Iordache Florin");
  await page.getByLabel(/^Prima zi de reluare/).fill("2031-03-11");
  await page.getByRole("button", { name: "Salvează reluarea" }).click();
  await expect(page.getByText("02.03.2031 – 10.03.2031")).toBeVisible();

  await page.getByRole("link", { name: "Generează decizia de suspendare" }).click();
  await page.getByLabel(/^Număr/).first().fill("15");
  await page.getByLabel(/^Data( \*)?$/).fill("2031-02-25");
  await page.getByRole("button", { name: "Generează documentul" }).click();
  await expect(page.locator(".document-preview")).toContainText("formare profesională");

  await openContract(page, "Iordache Florin");
  await page.getByRole("link", { name: /Generează decizia de încetare a suspendării/ }).click();
  await page.getByLabel(/^Număr/).first().fill("16");
  await page.getByLabel(/^Data( \*)?$/).fill("2031-03-10");
  await page.getByLabel(/^Având în vedere/).fill("cererea salariatului de reluare a activității");
  await page.getByRole("button", { name: "Generează documentul" }).click();
  await expect(page.locator(".document-preview")).toContainText("11.03.2031");
});

test("termination: last day worked, leave balance, liquidation note", async ({ page }) => {
  await hrAlfa(page);
  await openContract(page, "Moldovan Daniel");
  await page.getByRole("link", { name: "Încetare contract" }).click();
  await page.getByLabel(/^Temeiul legal/).selectOption({ label: "Acordul părților" });
  await page.getByLabel(/^Data încetării/).fill("2031-07-01");
  await expect(page.getByRole("status")).toContainText("Ultima zi lucrată: 30.06.2031");
  await page.getByRole("button", { name: "Salvează încetarea" }).click();
  await expect(page.getByText("Încetarea a fost înregistrată.")).toBeVisible();
  await expect(page.getByText("contractul încetează automat la data încetării")).toBeVisible();

  await page.getByLabel("Avansuri spre decontare").fill("150");
  await page.getByRole("button", { name: "Salvează lichidarea" }).click();
  await expect(page.getByText(/Lichidarea a fost salvată/)).toBeVisible();

  await page.getByRole("link", { name: "Generează nota de lichidare" }).click();
  await page.getByLabel(/^Data notei/).fill("2031-06-30");
  await page.getByRole("button", { name: "Generează documentul" }).click();
  const preview = page.locator(".document-preview");
  await expect(preview).toContainText("Moldovan");
  await expect(preview).toContainText("150");
});

test("registers: the next number is proposed and a duplicate needs confirmation", async ({ page }) => {
  await hrAlfa(page);
  await page.goto("/app/registers?r=incoming");
  await expect(page.getByText("Ultimul număr folosit:")).toBeVisible();
  await page.getByLabel(/^Număr( \*)?$/).fill("61");
  await page.getByLabel(/^Obiect/).fill("Cerere adeverință");
  await page.getByRole("button", { name: "Adaugă în registru" }).click();
  await expect(page.getByText("Numărul 61 este deja folosit în registru.")).toBeVisible();
  await page.getByLabel("Folosesc totuși acest număr").check();
  await page.getByRole("button", { name: "Adaugă în registru" }).click();
  await expect(page.getByText("Înregistrarea a fost adăugată.")).toBeVisible();
});

test("HR of Alfa cannot open a generated document of Beta", async ({ page }) => {
  const pool = new Pool({ connectionString: e2eEnv.DATABASE_OWNER_URL });
  const { rows } = await pool.query<{ company_id: string; person_id: string; contract_id: string }>(
    "select c.company_id, c.person_id, c.id as contract_id from contract c join company k on k.id = c.company_id where k.name = 'Beta Servicii IT SRL' limit 1",
  );
  const { rows: inserted } = await pool.query<{ id: string }>(
    "insert into generated_document (company_id, person_id, contract_id, template_code, template_version, title, data) values ($1, $2, $3, 'contract', 0, 'Contract Beta', '{}'::jsonb) returning id",
    [rows[0].company_id, rows[0].person_id, rows[0].contract_id],
  );
  await pool.end();
  await hrAlfa(page);
  for (const path of ["", "/docx", "/pdf", "/print"]) {
    const res = await page.request.get(`/app/documents/${inserted[0].id}${path}`);
    expect(res.status(), path || "page").toBe(404);
  }
});
