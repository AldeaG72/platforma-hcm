// In-app alerts against the test database (SPEC §6.20): every source, HR only,
// the manager sees only the team and only some kinds, isolation between companies.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makeCnp } from "@/lib/validation/cnp";
import { companyAlerts, hrAlerts, managerAlerts } from "@/server/alerts";
import { createCompany } from "@/server/companies";
import { AccessError, type LeaveActor } from "@/server/leave";
import { createEmployee } from "@/server/personnel";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const admin: AuditActor = { userId: "admin-al", name: "Admin Platformă" };
const hrAudit: AuditActor = { userId: "hr-al", name: "HR Alerte" };
const TODAY = "2026-12-08";
let companyId = "";
let otherId = "";

const companyData = (name: string, cui: string) => ({ name, registeredOffice: "Cluj", tradeRegisterNo: "J12/1/2021", cui, legalRepName: "Ion Pop", legalRepTitle: "Administrator", directorName: null, competentCourt: null });

let serial = 1;
async function hire(company: string, firstName: string, extra: Record<string, string> = {}) {
  const n = serial++;
  const res = await createEmployee(hrAudit, company, {
    lastName: "Alertă",
    firstName,
    cnp: makeCnp({ gender: n % 2 ? "M" : "F", birthDate: "1990-05-10", serial: 800 + n }),
    number: `B${n}`,
    signedOn: "2026-02-02",
    employeeNo: String(n).padStart(4, "0"),
    durationType: "indefinite",
    startDate: "2026-02-02",
    jobTitle: "Operator",
    corCode: "432102",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    baseSalary: "5000",
    annualLeaveDays: "21",
    managerPersonId: "",
    departmentId: "",
    ...extra,
  });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
  return res.personId;
}

const hr = (company = companyId): LeaveActor => ({ audit: hrAudit, companyId: company, personId: null, isHr: true });
const actorOf = (personId: string): LeaveActor => ({ audit: { userId: `u-${personId}`, name: "Șef" }, companyId, personId, isHr: false });

let boss = "";
let ana = "";
let bogdan = "";
let stranger = "";

beforeAll(async () => {
  await resetDatabase(owner.pool);
  companyId = await createCompany(admin, companyData("Alerte SRL", "18547290"));
  otherId = await createCompany(admin, companyData("Alte Alerte SRL", "14399840"));
  boss = await hire(companyId, "Mihai");
  ana = await hire(companyId, "Ana", { managerPersonId: boss });
  bogdan = await hire(companyId, "Bogdan");
  stranger = await hire(otherId, "Străin");

  // Ana: probation ends in 10 days, identity card expires in 20 days, fitness certificate expired
  await owner.db.update(s.contract).set({ probationEndDate: "2026-12-18" }).where(eq(s.contract.personId, ana));
  await owner.db.update(s.person).set({ idExpiresOn: "2026-12-28" }).where(eq(s.person.id, ana));
  const [cat] = await owner.db.insert(s.documentCategory).values({ companyId, name: "Medicina muncii" }).returning();
  const doc = (title: string, expiresOn: string, key: string) => ({ companyId, personId: ana, categoryId: cat.id, title, fileName: "f.pdf", storageKey: key, mimeType: "application/pdf", sizeBytes: 10, expiresOn, uploadedByName: "HR" });
  await owner.db.insert(s.employeeDocument).values([doc("Fișă de aptitudine", "2026-12-01", "k1"), doc("Fișă de aptitudine veche", "2025-12-01", "k0")]);
  // a renewed copy hides the old one
  await owner.db.insert(s.employeeDocument).values([doc("Fișă de aptitudine veche", "2027-12-01", "k2")]);

  // Bogdan: fixed-term contract ending in 30 days, work permit in 50 days, scheduled addendum in 5 days
  const [c] = await owner.db.update(s.contract).set({ durationType: "fixed", endDate: "2027-01-07" }).where(eq(s.contract.personId, bogdan)).returning();
  await owner.db.update(s.person).set({ workPermitExpiresOn: "2027-01-27" }).where(eq(s.person.id, bogdan));
  await owner.db.insert(s.contractChange).values({ companyId, contractId: c.id, field: "baseSalary", oldValue: "5000", newValue: "5500", effectiveDate: "2026-12-13", addendumNo: 1, status: "scheduled", createdByName: "HR" });

  // the other company: an expired identity card that Alfa must never see
  await owner.db.update(s.person).set({ idExpiresOn: "2026-12-01" }).where(eq(s.person.id, stranger));
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("HR alerts", () => {
  it("collects every source, most urgent first", async () => {
    const alerts = await hrAlerts(hr(), TODAY);
    const brief = alerts.map((a) => [a.kind, a.severity, a.name, a.date]);
    expect(brief).toEqual([
      ["document_expiry", "danger", "Alertă Ana", "2026-12-01"],
      ["addendum", "warning", "Alertă Bogdan", "2026-12-13"],
      ["probation", "warning", "Alertă Ana", "2026-12-18"],
      ["id_expiry", "warning", "Alertă Ana", "2026-12-28"],
      ["contract_end", "info", "Alertă Bogdan", "2027-01-07"],
      ["permit_expiry", "info", "Alertă Bogdan", "2027-01-27"],
    ]);
    expect(alerts.find((a) => a.kind === "addendum")?.text).toContain("AA1");
    expect(alerts.find((a) => a.kind === "addendum")?.text).toContain("salariu");
  });

  it("only HR sees the company alerts", async () => {
    await expect(hrAlerts(actorOf(ana), TODAY)).rejects.toThrow(AccessError);
  });

  it("isolation: each company sees only its own alerts", async () => {
    const other = await hrAlerts(hr(otherId), TODAY);
    expect(other.map((a) => a.name)).toEqual(["Alertă Străin"]);
    const mine = await companyAlerts(companyId, TODAY);
    expect(mine.some((a) => a.personId === stranger)).toBe(false);
  });
});

describe("manager alerts", () => {
  it("shows only the team, without identity documents or salaries", async () => {
    const alerts = await managerAlerts(actorOf(boss), TODAY);
    expect(alerts.map((a) => [a.kind, a.name])).toEqual([
      ["document_expiry", "Alertă Ana"],
      ["probation", "Alertă Ana"],
    ]);
    expect(alerts[0].text).not.toContain("aptitudine veche");
    expect(alerts.every((a) => a.href === "/app/team")).toBe(true);
  });

  it("an employee without a team has no alerts", async () => {
    expect(await managerAlerts(actorOf(bogdan), TODAY)).toEqual([]);
  });
});
