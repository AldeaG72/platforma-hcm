// Stage 4 flows in a real browser: the employee asks for leave from their own
// account, the manager approves it in "Echipa mea", HR gives the final approval;
// what the employee and the manager may not open; negative balance; the employee
// account created by HR – and isolation between companies.
import { Pool } from "pg";
import { expect, test } from "@playwright/test";
import { e2eEnv } from "../../playwright.config";
import { hrAlfa, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const IOANA = "ioana.neagu@alfa.test";
const ALINA = "alina.dobre@alfa.test";
const COSMIN = "cosmin.barbu@alfa.test";

/** Monday and Tuesday of the second week of February next year: working days, inside one year. */
function nextYearDays(): { start: string; end: string } {
  const year = new Date().getFullYear() + 1;
  const d = new Date(Date.UTC(year, 1, 8));
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  const start = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 1);
  return { start, end: d.toISOString().slice(0, 10) };
}

async function query<T extends object>(sql: string, params: unknown[] = []): Promise<T[]> {
  const pool = new Pool({ connectionString: e2eEnv.DATABASE_OWNER_URL });
  try {
    return (await pool.query<T>(sql, params)).rows;
  } finally {
    await pool.end();
  }
}

let requestUrl = "";

test("employee sees the balance and sends a leave request to the manager", async ({ page }) => {
  await signIn(page, IOANA);
  await expect(page).toHaveURL(/\/app\/me$/);
  await expect(page.getByRole("heading", { name: "Bună, Ioana!" })).toBeVisible();
  await expect(page.getByText("zile disponibile azi").first()).toBeVisible();

  await page.getByRole("link", { name: "Cerere de concediu" }).click();
  await expect(page.getByRole("heading", { name: "Cererile mele" })).toBeVisible();
  const { start, end } = nextYearDays();
  await page.getByLabel(/^Tipul concediului/).selectOption({ label: "Concediu de odihnă" });
  await page.getByLabel(/^De la/).fill(start);
  await page.getByLabel(/^Până la/).fill(end);
  await page.getByRole("button", { name: "Trimite cererea" }).click();
  await expect(page.getByText("Cererea a fost trimisă managerului.")).toBeVisible();
  await expect(page.getByText("La manager").first()).toBeVisible();
  requestUrl = new URL(page.url()).pathname;
});

test("employee cannot open HR pages or another person's request", async ({ page }) => {
  await signIn(page, IOANA);
  await expect(page).toHaveURL(/\/app\/me$/);
  await page.goto("/app/leave");
  await expect(page.getByText("Acces interzis")).toBeVisible();
  await page.goto("/app/employees");
  await expect(page.getByText("Acces interzis")).toBeVisible();

  const [other] = await query<{ id: string }>(
    "select r.id from leave_request r join person p on p.id = r.person_id where p.last_name = 'Barbu' and p.first_name = 'Cosmin' limit 1",
  );
  const res = await page.goto(`/app/leave/${other.id}`);
  expect(res?.status()).toBe(404);
});

test("manager approves the request in Echipa mea; HR gives the final approval", async ({ page, browser }) => {
  await signIn(page, ALINA);
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto("/app/team/approvals");
  await expect(page.getByRole("heading", { name: "De aprobat" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Neagu Ioana" }).first()).toBeVisible();

  await page.goto(requestUrl);
  await page.getByRole("button", { name: "Aprob", exact: true }).click();
  await expect(page.getByText("La HR").first()).toBeVisible();

  // The manager cannot see the requests of people outside the team.
  const [outside] = await query<{ id: string }>(
    "select r.id from leave_request r join person p on p.id = r.person_id where p.last_name = 'Ene' and p.first_name = 'Larisa' limit 1",
  );
  const res = await page.goto(`/app/leave/${outside.id}`);
  expect(res?.status()).toBe(404);

  const hrContext = await browser.newContext();
  const hr = await hrContext.newPage();
  await hrAlfa(hr);
  await hr.goto("/app/leave");
  await expect(hr.getByRole("link", { name: /Neagu Ioana/ }).first()).toBeVisible();
  await hr.goto(requestUrl);
  await hr.getByRole("button", { name: "Aprob", exact: true }).click();
  await expect(hr.getByText("Aprobată").first()).toBeVisible();
  await hrContext.close();
});

test("a leave taken in advance shows the negative balance to the employee", async ({ page }) => {
  await signIn(page, COSMIN);
  await expect(page).toHaveURL(/\/app\/me$/);
  await expect(page.getByText(/^Sold negativ: ați luat în avans/)).toBeVisible();
});

test("HR creates an employee account from the profile; the invitation goes out by email", async ({ page }) => {
  await hrAlfa(page);
  await page.goto("/app/employees?q=Ene&status=all");
  await page.getByRole("link", { name: "Ene Larisa" }).first().click();
  await expect(page.getByText("Cont de angajat")).toBeVisible();
  await page.getByLabel(/^Emailul angajatului/).fill("larisa.ene@alfa.test");
  await page.getByRole("button", { name: "Creează cont și trimite invitația" }).click();
  // The form gives way to the account, waiting for the person to accept the invitation.
  await expect(page.getByRole("button", { name: "Retrimite invitația" })).toBeVisible();
  await expect(page.getByText("larisa.ene@alfa.test")).toBeVisible();
  await expect(page.getByText("Invitat", { exact: true })).toBeVisible();
  await page.goto("/dev/emails");
  await expect(page.getByTestId("dev-email").filter({ has: page.getByTestId("dev-email-to").getByText("larisa.ene@alfa.test", { exact: true }) }).first()).toBeVisible();
});

test("HR of Alfa cannot open a leave request of Beta, even with the exact id", async ({ page }) => {
  const [c] = await query<{ company_id: string; person_id: string; id: string }>(
    "select c.company_id, c.person_id, c.id from contract c join company k on k.id = c.company_id where k.name = 'Beta Servicii IT SRL' limit 1",
  );
  await query("insert into leave_type (company_id, key, code, name, kind) values ($1, 'co', 'CO', 'Concediu de odihnă', 'annual') on conflict do nothing", [c.company_id]);
  const [t] = await query<{ id: string }>("select id from leave_type where company_id = $1 and key = 'co'", [c.company_id]);
  const [r] = await query<{ id: string }>(
    "insert into leave_request (company_id, contract_id, person_id, leave_type_id, start_date, end_date, days, status, created_by_name) values ($1, $2, $3, $4, '2026-03-02', '2026-03-03', 2, 'approved', 'HR Beta') returning id",
    [c.company_id, c.id, c.person_id, t.id],
  );
  await hrAlfa(page);
  const res = await page.goto(`/app/leave/${r.id}`);
  expect(res?.status()).toBe(404);
});
