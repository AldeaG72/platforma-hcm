// In-app alerts against the test database (SPEC §6.20): every source, HR only,
// the manager sees only themselves and the team, by the visibility rules,
// thresholds set by HR per company, isolation between companies.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makeCnp } from "@/lib/validation/cnp";
import { DEFAULT_ALERT_SETTINGS } from "@/lib/alerts";
import { companyAlerts, getAlertSettings, hrAlerts, managerAlerts, saveAlertSettings } from "@/server/alerts";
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
  // Every contract gets the company's default schedule (created with the company); one test below removes it.
  await owner.pool.query("update contract c set work_schedule_id = w.id from work_schedule w where w.company_id = c.company_id");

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

  it("never shows people outside the team (Bogdan's addendum stays hidden)", async () => {
    const alerts = await managerAlerts(actorOf(boss), TODAY);
    expect(alerts.some((a) => a.personId === bogdan || a.personId === stranger)).toBe(false);
  });

  it("shows team identity documents only when HR allows them", async () => {
    const [rule] = await owner.db.insert(s.managerVisibility).values({ companyId, managerPersonId: null, fields: { identity: true } }).returning();
    try {
      const alerts = await managerAlerts(actorOf(boss), TODAY);
      expect(alerts.map((a) => a.kind)).toContain("id_expiry");
    } finally {
      await owner.db.delete(s.managerVisibility).where(eq(s.managerVisibility.id, rule.id));
    }
  });

  it("an employee sees their own alerts, marked and linked to their account", async () => {
    const alerts = await managerAlerts(actorOf(bogdan), TODAY);
    expect(alerts.map((a) => [a.kind, a.name, a.href])).toEqual([
      ["addendum", "Alertă Bogdan (dvs.)", "/app/me"],
      ["contract_end", "Alertă Bogdan (dvs.)", "/app/me"],
      ["permit_expiry", "Alertă Bogdan (dvs.)", "/app/me/profile"],
    ]);
  });
});

const formOf = (settings = DEFAULT_ALERT_SETTINGS, changes: Record<string, string | null> = {}) => {
  const m = new Map<string, string>([["signatureUrgentAfter", String(settings.signatureUrgentAfter)]]);
  for (const [k, on] of Object.entries(settings.enabled)) if (on) m.set(`on_${k}`, "on");
  for (const [k, t] of Object.entries(settings.days)) {
    m.set(`notice_${k}`, String(t.notice));
    m.set(`urgent_${k}`, String(t.urgent));
  }
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) m.delete(k);
    else m.set(k, v);
  }
  return m;
};

describe("alert thresholds set by HR", () => {
  it("only HR changes them, and invalid values are refused", async () => {
    await expect(saveAlertSettings(actorOf(boss), formOf())).rejects.toThrow(AccessError);
    const res = await saveAlertSettings(hr(), formOf(undefined, { urgent_identity: "90" }));
    expect(res.ok).toBe(false);
  });

  it("custom thresholds and switched-off kinds change the alerts, only for that company", async () => {
    try {
      // identity documents: 10 days ahead, urgent at 5 → Ana's card (20 days) and Bogdan's permit (50) drop out; probation off
      const res = await saveAlertSettings(hr(), formOf(undefined, { notice_identity: "10", urgent_identity: "5", on_probation: null, notice_contract_end: "60", urgent_contract_end: "30" }));
      expect(res).toEqual({ ok: true });
      const kinds = (await hrAlerts(hr(), TODAY)).map((a) => [a.kind, a.severity]);
      expect(kinds).toEqual([
        ["document_expiry", "danger"],
        ["addendum", "warning"],
        ["contract_end", "warning"],
      ]);
      // the manager is filtered by the same settings
      expect((await managerAlerts(actorOf(boss), TODAY)).map((a) => a.kind)).toEqual(["document_expiry"]);
      // the other company keeps the defaults
      expect((await getAlertSettings(otherId)).days.identity).toEqual({ notice: 60, urgent: 30 });
      expect((await hrAlerts(hr(otherId), TODAY)).map((a) => a.name)).toEqual(["Alertă Străin"]);
      const audit = await owner.db.select().from(s.auditLog).where(eq(s.auditLog.action, "alert_setting.updated"));
      expect(audit).toHaveLength(1);
      expect(audit[0].companyId).toBe(companyId);
    } finally {
      await owner.db.delete(s.alertSetting).where(eq(s.alertSetting.companyId, companyId));
    }
  });
});

describe("work schedule alerts (audit 2026-12-08)", () => {
  it("flags a contract without a schedule and an individual schedule not filled in this month", async () => {
    const strangerContract = (await owner.db.select().from(s.contract).where(eq(s.contract.personId, stranger)))[0];
    try {
      await owner.db.update(s.contract).set({ workScheduleId: null }).where(eq(s.contract.id, strangerContract.id));
      let other = await hrAlerts(hr(otherId), TODAY);
      expect(other.find((a) => a.kind === "schedule_missing")?.text).toContain("nu are program de lucru");

      const [ind] = await owner.db.insert(s.workSchedule).values({ companyId: otherId, name: "Individual", kind: "individual", hoursPerDay: 8 }).returning();
      await owner.db.update(s.contract).set({ workScheduleId: ind.id }).where(eq(s.contract.id, strangerContract.id));
      other = await hrAlerts(hr(otherId), TODAY);
      const a = other.find((x) => x.kind === "schedule_missing");
      expect(a?.text).toContain("Programul individual");
      expect(a?.href).toBe(`/app/timesheet/${TODAY.slice(0, 7)}/${strangerContract.id}`);
      // The other company never sees it.
      expect((await companyAlerts(companyId, TODAY)).some((x) => x.kind === "schedule_missing")).toBe(false);
    } finally {
      await owner.db.update(s.contract).set({ workScheduleId: strangerContract.workScheduleId }).where(eq(s.contract.id, strangerContract.id));
    }
  });
});
