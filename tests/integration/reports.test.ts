// Excel reports against the test database (SPEC §6.17): the data of each report,
// the workbook, HR only, the audit entry for every export, isolation between companies.
import { eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { REPORTS } from "@/lib/reports";
import { makeCnp } from "@/lib/validation/cnp";
import { createCompany } from "@/server/companies";
import { AccessError, type LeaveActor } from "@/server/leave";
import { createEmployee } from "@/server/personnel";
import { exportReport, reportData } from "@/server/reports";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const admin: AuditActor = { userId: "admin-rep", name: "Admin Platformă" };
const hrAudit: AuditActor = { userId: "hr-rep", name: "HR Rapoarte" };
const TODAY = "2026-12-08";
let companyId = "";
let otherId = "";
let deptA = "";

const companyData = (name: string, cui: string) => ({ name, registeredOffice: "Brașov", tradeRegisterNo: "J08/1/2021", cui, legalRepName: "Ion Pop", legalRepTitle: "Administrator", directorName: null, competentCourt: null });

let serial = 1;
async function hire(company: string, firstName: string, startDate: string, birthDate: string, extra: Record<string, string> = {}) {
  const n = serial++;
  const res = await createEmployee(hrAudit, company, {
    lastName: "Raport",
    firstName,
    cnp: makeCnp({ gender: n % 2 ? "M" : "F", birthDate, serial: 900 + n }),
    number: `R${n}`,
    signedOn: startDate,
    employeeNo: String(n).padStart(4, "0"),
    durationType: "indefinite",
    startDate,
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

async function leave(personId: string, terminationDate: string, category: "voluntary" | "employer" | "law") {
  const [c] = await owner.db.select().from(s.contract).where(eq(s.contract.personId, personId));
  await owner.db.insert(s.termination).values({ companyId: c.companyId, contractId: c.id, terminationDate, lastWorkedDay: terminationDate, basisCode: "x", legalBasis: "art. 81 Codul muncii", category });
  if (terminationDate <= TODAY) await owner.db.update(s.contract).set({ status: "terminated" }).where(eq(s.contract.id, c.id));
}

const hr = (company = companyId): LeaveActor => ({ audit: hrAudit, companyId: company, personId: null, isHr: true });

beforeAll(async () => {
  await resetDatabase(owner.pool);
  companyId = await createCompany(admin, companyData("Rapoarte SRL", "18547290"));
  otherId = await createCompany(admin, companyData("Alte Rapoarte SRL", "14399840"));
  [{ id: deptA }] = await owner.db.insert(s.department).values({ companyId, name: "Producție" }).returning();
  await hire(companyId, "Ana", "2015-03-01", "1980-04-10", { departmentId: deptA });
  await hire(companyId, "Bogdan", "2026-02-01", "2003-07-01", { departmentId: deptA });
  const cristi = await hire(companyId, "Cristi", "2024-01-15", "1995-01-01");
  const dana = await hire(companyId, "Dana", "2025-05-01", "1990-01-01");
  await leave(cristi, "2026-06-01", "voluntary");
  await leave(dana, "2026-09-15", "employer");
  await hire(otherId, "Străin", "2026-03-01", "1985-01-01");
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("report data", () => {
  it("active register at a date counts who was employed then", async () => {
    const before = await reportData(hr(), "active_register", { date: "2026-05-31" }, TODAY);
    expect(before.sheets[0].rows.map((r) => r.name)).toEqual(["Raport Ana", "Raport Bogdan", "Raport Cristi", "Raport Dana"]);
    const now = await reportData(hr(), "active_register", { date: TODAY }, TODAY);
    expect(now.sheets[0].rows.map((r) => [r.name, r.department])).toEqual([
      ["Raport Ana", "Producție"],
      ["Raport Bogdan", "Producție"],
    ]);
  });

  it("turnover splits exits into voluntary and employer-initiated", async () => {
    const d = await reportData(hr(), "turnover", { from: "2026-01-01", to: TODAY }, TODAY);
    const summary = Object.fromEntries(d.sheets[0].rows.map((r) => [r.label, r.value]));
    expect(summary["Intrări (angajări)"]).toBe(1);
    expect(summary["Ieșiri (încetări)"]).toBe(2);
    expect(summary["— voluntare"]).toBe(1);
    expect(summary["— inițiate de angajator"]).toBe(1);
    // active 3 on 1 Jan (Ana, Cristi, Dana), 2 at the end: 2 / 2.5
    expect(summary["Rata fluctuației (%) = ieșiri / efectiv mediu"]).toBe(80);
    const bySeniority = d.sheets.find((x) => x.name === "Ieșiri pe vechime")!.rows;
    expect(bySeniority.find((r) => r.band === "sub 1 an")?.exits).toBe(0);
    expect(bySeniority.find((r) => r.band === "1–3 ani")?.exits).toBe(2);
  });

  it("demographics group by age and seniority", async () => {
    const d = await reportData(hr(), "demographics", { date: TODAY }, TODAY);
    const age = Object.fromEntries(d.sheets.find((x) => x.name === "Vârstă")!.rows.map((r) => [r.label, r.count]));
    expect(age).toMatchObject({ "sub 25": 1, "45–54": 1 });
    const sen = Object.fromEntries(d.sheets.find((x) => x.name === "Vechime")!.rows.map((r) => [r.label, r.count]));
    expect(sen).toMatchObject({ "sub 1 an": 1, "peste 10 ani": 1 });
  });

  it("leave report lists the annual leave of every contract of the year", async () => {
    const d = await reportData(hr(), "leave", { year: 2026 }, TODAY);
    expect(d.sheets[0].rows).toHaveLength(4);
    const ana = d.sheets[0].rows.find((r) => r.name === "Raport Ana")!;
    expect(ana.right).toBe(21);
    expect(ana.remaining).toBe(21);
  });

  it("every report builds without errors", async () => {
    const params = { date: TODAY, from: "2026-01-01", to: TODAY, year: 2026, month: "2026-11", horizon: 90 };
    for (const r of REPORTS) {
      const d = await reportData(hr(), r.key, params, TODAY);
      expect(d.sheets.length).toBeGreaterThan(0);
    }
  });
});

describe("export", () => {
  it("writes a workbook with the title block and real dates, and records the export", async () => {
    const { bytes, fileName } = await exportReport(hr(), "active_register", { date: TODAY }, TODAY);
    expect(fileName).toBe("Registrul_angajatilor_activi_2026-12-08.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(bytes).buffer as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect(ws.getCell("A1").value).toBe("Rapoarte SRL");
    expect(ws.getCell("A5").value).toBe("Marca");
    expect(ws.getCell("I6").value).toBeInstanceOf(Date);
    const audit = await owner.db.select().from(s.auditLog).where(eq(s.auditLog.action, "report.exported"));
    expect(audit).toHaveLength(1);
    expect(audit[0].companyId).toBe(companyId);
    expect(audit[0].actorName).toBe("HR Rapoarte");
  });

  it("only HR exports reports", async () => {
    const emp: LeaveActor = { audit: { userId: "u", name: "Angajat" }, companyId, personId: null, isHr: false };
    await expect(reportData(emp, "active_register", { date: TODAY }, TODAY)).rejects.toThrow(AccessError);
  });

  it("isolation: a company's report holds only its own people", async () => {
    const d = await reportData(hr(otherId), "active_register", { date: TODAY }, TODAY);
    expect(d.sheets[0].rows.map((r) => r.name)).toEqual(["Raport Străin"]);
    const t = await reportData(hr(otherId), "turnover", { from: "2026-01-01", to: TODAY }, TODAY);
    expect(t.sheets.find((x) => x.name === "Ieșiri")!.rows).toHaveLength(0);
  });
});
