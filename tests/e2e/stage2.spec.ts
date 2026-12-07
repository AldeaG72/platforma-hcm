// Stage 2 flows in a real browser: employees, contract history, documents,
// Excel import, org chart – and isolation between companies.
import ExcelJS from "exceljs";
import { Pool } from "pg";
import { expect, test, type Page } from "@playwright/test";
import { makeCnp } from "@/lib/validation/cnp";
import { e2eEnv } from "../../playwright.config";
import { rememberHrAlfaSecret, setUpSecondFactor, signIn, signInWith2fa } from "./helpers";

test.describe.configure({ mode: "serial" });

const HR = "hr@alfa.test";
let secret = "";
const newCnp = makeCnp({ gender: "F", birthDate: "1994-07-21", county: 22, serial: 777 });

async function hr(page: Page) {
  await signInWith2fa(page, HR, secret);
}

test("HR of Alfa sets up the second factor and sees the seeded employees", async ({ page }) => {
  await signIn(page, HR);
  secret = await setUpSecondFactor(page);
  rememberHrAlfaSecret(secret);
  await page.goto("/app/employees");
  await expect(page.getByRole("heading", { name: "Angajați" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Dobre Alina" })).toBeVisible();
  await page.getByLabel("Caută").fill("Thapa");
  await page.getByRole("button", { name: "Filtrează" }).click();
  await expect(page.getByRole("link", { name: "Thapa Ramesh" })).toBeVisible();
  await expect(page.getByText("Străin")).toBeVisible();
});

test("adds an employee: CNP checked, birth date derived, probation computed", async ({ page }) => {
  await hr(page);
  await page.goto("/app/employees/new");
  await page.getByLabel(/^Nume( \*)?$/).fill("Radulescu");
  await page.getByLabel(/^Prenume( \*)?$/).fill("Teodora");
  await page.getByLabel(/^CNP/).fill(newCnp.slice(0, 12) + ((Number(newCnp[12]) + 1) % 10));
  await expect(page.getByText("Cifra de control a CNP-ului nu este corectă.")).toBeVisible();
  await page.getByLabel(/^CNP/).fill(newCnp);
  await expect(page.getByText("Valid – născut(ă) la 21.07.1994, feminin.")).toBeVisible();
  await page.getByLabel(/^Nr. contract/).fill("E2E-1");
  await page.getByLabel(/^Data contractului/).fill("2027-01-04");
  await page.getByLabel(/^Marca/).fill("5001");
  await page.getByLabel(/^Data începerii activității/).fill("2027-01-04");
  await page.getByLabel(/^Funcție( \*)?$/).fill("Operator date");
  await page.getByLabel(/^Cod COR/).fill("411301");
  await page.getByLabel(/^Departament$/).selectOption({ label: "Vânzări" });
  await page.getByLabel(/^Echipă$/).selectOption({ label: "Vânzări B2B" });
  await page.getByLabel(/^Manager$/).selectOption({ label: "Dobre Alina" });
  await page.getByLabel(/^Salariu de bază brut/).fill("4700");
  await expect(page.getByText("Durată nedeterminată, funcție de execuție: maximum 90 de zile calendaristice.")).toBeVisible();
  await page.getByRole("button", { name: "Salvează angajatul" }).click();

  await expect(page.getByText("Angajatul a fost salvat.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Radulescu Teodora" })).toBeVisible();
  await page.getByRole("link", { name: "Contract", exact: true }).click();
  await expect(page.getByText("90 zile calendaristice, până la 03.04.2027")).toBeVisible();
});

test("a contract change dated in the future is scheduled with addendum AA1", async ({ page }) => {
  await hr(page);
  await page.goto("/app/employees?q=Radulescu");
  await page.getByRole("link", { name: "Radulescu Teodora" }).click();
  await page.getByRole("link", { name: "Contract", exact: true }).click();
  await page.getByText("Modifică contractul (cu dată de aplicare)").click();
  await page.getByLabel(/^Data aplicării/).fill("2030-03-01");
  await page.getByLabel(/^Motiv$/).fill("Evaluare");
  await page.getByLabel(/^Salariu de bază brut/).fill("5100");
  await page.getByLabel(/^Mod de lucru/).selectOption({ label: "Hibrid" });
  await page.getByRole("button", { name: "Salvează modificarea" }).click();
  await expect(page.getByText("Modificarea (2 câmpuri) în baza actului adițional AA1 a fost programată")).toBeVisible();

  await page.getByRole("link", { name: "Istoric" }).click();
  await expect(page.getByText("Modificare salariu de bază brut la 5.100 lei din 4.700 lei în baza actului adițional AA1 din data de 01.03.2030")).toBeVisible();
  await expect(page.getByText("Programată").first()).toBeVisible();
});

test("documents go to a private file and open only through a signed link", async ({ page }) => {
  await hr(page);
  await page.goto("/app/employees?q=Radulescu");
  await page.getByRole("link", { name: "Radulescu Teodora" }).click();
  await page.getByRole("navigation", { name: "Fișa angajatului" }).getByRole("link", { name: "Documente" }).click();
  await page.getByLabel(/^Fișier/).setInputFiles({ name: "ci.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% test\n%%EOF\n") });
  await page.getByLabel(/^Categorie/).selectOption({ label: "Identitate" });
  await page.getByLabel(/^Titlu/).fill("Copie carte de identitate");
  await page.getByRole("button", { name: "Încarcă" }).click();
  await expect(page.getByText("Documentul a fost încărcat în dosar.")).toBeVisible();

  const link = page.getByRole("link", { name: "Copie carte de identitate" });
  const href = (await link.getAttribute("href"))!;
  const ok = await page.request.get(href);
  expect(ok.status()).toBe(200);
  expect(ok.headers()["content-type"]).toBe("application/pdf");
  // Tampered signature or no signature → refused.
  expect((await page.request.get(href.replace(/sig=[^&]+/, "sig=abc"))).status()).toBe(404);
  expect((await page.request.get(href.split("?")[0])).status()).toBe(404);
});

test("Excel import: errors are listed, then a corrected file is saved after confirmation", async ({ page }) => {
  await hr(page);
  await page.goto("/app/employees/import");
  const template = await page.request.get("/app/employees/import/template");
  expect(template.status()).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await template.body()) as never);
  const put = (sheet: string, values: Record<string, unknown>) => {
    const ws = wb.getWorksheet(sheet)!;
    const headers = (ws.getRow(1).values as string[]).slice(1);
    headers.forEach((h, j) => (ws.getCell(3, j + 1).value = (values[h] ?? null) as ExcelJS.CellValue));
  };
  const cnp = makeCnp({ gender: "M", birthDate: "1991-01-31", county: 12, serial: 888 });
  put("Angajați", { CNP: cnp, Nume: "Importat", Prenume: "Vlad" });
  put("Contracte", {
    "CNP angajat": cnp,
    "Marcă": "6001",
    "Nr. contract": "IMP-1",
    "Data contract": "15.01.2027",
    "Data început": "15.01.2027",
    "Durată": "Nedeterminată",
    "Funcție": "Gestionar",
    "Cod COR": "432102",
    "Tip funcție": "Execuție",
    "Normă": "Normă întreagă",
    "Mod de lucru": "Birou",
    "Departament": "Logistică",
    "Echipă": "Depozit",
    "Manager (marcă sau CNP)": "9999",
    "Salariu de bază brut": 4600,
  });
  const upload = async () => {
    await page.getByLabel("Fișier Excel (.xlsx)").setInputFiles({ name: "import.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
    await page.getByRole("button", { name: "Verifică fișierul" }).click();
  };
  await upload();
  await expect(page.getByText("Manager inexistent: „9999”")).toBeVisible();

  put("Contracte", { "CNP angajat": cnp, "Marcă": "6001", "Nr. contract": "IMP-1", "Data contract": "15.01.2027", "Data început": "15.01.2027", "Durată": "Nedeterminată", "Funcție": "Gestionar", "Cod COR": "432102", "Tip funcție": "Execuție", "Normă": "Normă întreagă", "Mod de lucru": "Birou", "Departament": "Logistică", "Echipă": "Depozit", "Manager (marcă sau CNP)": "1013", "Salariu de bază brut": 4600 });
  await upload();
  await expect(page.getByText("Fișierul nu are erori.")).toBeVisible();
  await page.getByRole("button", { name: "Confirmă și salvează" }).click();
  await expect(page.getByText("Importul a fost salvat: 1 persoane, 1 contracte")).toBeVisible();

  await page.goto("/app/employees?q=6001");
  await expect(page.getByRole("link", { name: "Importat Vlad" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Nistor Vasile" })).toBeVisible();
});

test("org chart shows the reporting lines and a short card", async ({ page }) => {
  await hr(page);
  await page.goto("/app/org-chart");
  await expect(page.getByText("Constantinescu Maria").first()).toBeVisible();
  await page.getByLabel("Caută").fill("Thapa");
  await page.getByText("Thapa Ramesh").click();
  await expect(page.getByText("Manager: Nistor Vasile")).toBeVisible();
  await expect(page.getByRole("link", { name: "Deschide fișa" })).toBeVisible();
  await page.getByRole("button", { name: "Departamente și echipe" }).click();
  await page.getByLabel("Caută").fill("");
  await expect(page.getByRole("heading", { name: /^Logistică/ })).toBeVisible();
});

test("HR of Alfa cannot open an employee of Beta, even with the exact id", async ({ page }) => {
  const pool = new Pool({ connectionString: e2eEnv.DATABASE_OWNER_URL });
  const { rows } = await pool.query<{ id: string }>(
    "select p.id from person p join company c on c.id = p.company_id where c.name = 'Beta Servicii IT SRL' limit 1",
  );
  await pool.end();
  await hr(page);
  const res = await page.goto(`/app/employees/${rows[0].id}`);
  expect(res?.status()).toBe(404);
});
