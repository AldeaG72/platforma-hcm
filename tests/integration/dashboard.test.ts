// The customizable HR dashboard against the test database (SPEC §6.16): own
// layout, company default for new users, data of the elements, HR only, isolation.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { DEFAULT_LAYOUT, WIDGETS } from "@/lib/dashboard";
import { makeCnp } from "@/lib/validation/cnp";
import { createCompany } from "@/server/companies";
import { dashboardData, getLayout, resetLayout, saveLayout, widgetData } from "@/server/dashboard";
import { AccessError, type LeaveActor } from "@/server/leave";
import { createEmployee } from "@/server/personnel";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const admin: AuditActor = { userId: "admin-db", name: "Admin Platformă" };
const TODAY = "2026-12-08";
let companyId = "";
let otherId = "";

const companyData = (name: string, cui: string) => ({
  name,
  registeredOffice: "Sibiu",
  tradeRegisterNo: "J32/1/2021",
  cui,
  legalRepName: "Ion Pop",
  legalRepTitle: "Administrator",
  directorName: null,
  competentCourt: null,
});
const hr = (userId: string, company = companyId): LeaveActor => ({ audit: { userId, name: `HR ${userId}` }, companyId: company, personId: null, isHr: true });

let serial = 1;
async function hire(company: string, firstName: string, departmentId: string, baseSalary: string) {
  const n = serial++;
  const res = await createEmployee(admin, company, {
    lastName: "Panou",
    firstName,
    cnp: makeCnp({ gender: "F", birthDate: "1992-02-02", serial: 600 + n }),
    number: `P${n}`,
    signedOn: "2026-03-02",
    employeeNo: String(n).padStart(4, "0"),
    durationType: "indefinite",
    startDate: "2026-03-02",
    jobTitle: "Operator",
    corCode: "432102",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    baseSalary,
    annualLeaveDays: "21",
    managerPersonId: "",
    departmentId,
  });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
}

beforeAll(async () => {
  await resetDatabase(owner.pool);
  companyId = await createCompany(admin, companyData("Panou SRL", "18547290"));
  otherId = await createCompany(admin, companyData("Alt Panou SRL", "14399840"));
  const [d] = await owner.db.insert(s.department).values({ companyId, name: "Vânzări" }).returning();
  await hire(companyId, "Ana", d.id, "6000");
  await hire(companyId, "Bia", d.id, "4000");
  await hire(otherId, "Străina", "", "9000");
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("layout", () => {
  it("starts from the platform default, then the company default, then the user's own", async () => {
    expect(await getLayout(hr("u1"))).toEqual({ ...DEFAULT_LAYOUT, source: "platform" });
    await saveLayout(hr("u1"), { period: "last12", widgets: [{ key: "headcount" }, { key: "by_department", chart: "pie" }] }, true);
    const fresh = await getLayout(hr("u2"));
    expect([fresh.source, fresh.period, fresh.widgets.map((w) => w.key)]).toEqual(["company", "last12", ["headcount", "by_department"]]);
    await saveLayout(hr("u2"), { period: "month", widgets: [{ key: "alerts" }] });
    expect((await getLayout(hr("u2"))).widgets).toEqual([{ key: "alerts" }]);
    expect((await getLayout(hr("u1"))).source).toBe("company");
    await resetLayout(hr("u2"));
    expect((await getLayout(hr("u2"))).source).toBe("company");
  });

  it("isolation: another company does not get this company's default", async () => {
    expect((await getLayout(hr("u1", otherId))).source).toBe("platform");
  });

  it("only HR has a dashboard", async () => {
    const emp: LeaveActor = { audit: { userId: "e", name: "E" }, companyId, personId: null, isHr: false };
    await expect(getLayout(emp)).rejects.toThrow(AccessError);
    await expect(saveLayout(emp, DEFAULT_LAYOUT)).rejects.toThrow(AccessError);
    await expect(widgetData(emp, "headcount", "year", TODAY)).rejects.toThrow(AccessError);
  });
});

describe("element data", () => {
  it("counts, distributions and costs of this company only", async () => {
    expect((await widgetData(hr("u1"), "headcount", "year", TODAY)).kpi?.value).toBe("2");
    expect((await widgetData(hr("u1", otherId), "headcount", "year", TODAY)).kpi?.value).toBe("1");
    expect((await widgetData(hr("u1"), "by_department", "year", TODAY)).series).toEqual([{ label: "Vânzări", value: 2 }]);
    const noPayroll = await widgetData(hr("u1"), "cost_by_department", "year", TODAY);
    expect(noPayroll.series).toEqual([{ label: "Vânzări", value: 10000, value2: 0 }]);
    expect(noPayroll.note).toContain("după ce statele");
    const hires = await widgetData(hr("u1"), "hires_exits", "year", TODAY);
    expect(hires.series?.find((p) => p.label === "mar. 26")).toEqual({ label: "mar. 26", value: 2, value2: 0 });
    const trend = await widgetData(hr("u1"), "headcount_trend", "year", TODAY);
    expect(trend.series?.map((p) => p.value)).toEqual([0, 0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]);
  });

  it("real cost comes from approved statements only, as a monthly average, per company", async () => {
    const contracts = await owner.db.select({ id: s.contract.id, companyId: s.contract.companyId, salary: s.contract.baseSalary }).from(s.contract);
    const ana = contracts.find((c) => c.companyId === companyId && c.salary === "6000.00")!;
    const bia = contracts.find((c) => c.companyId === companyId && c.salary === "4000.00")!;
    const stranger = contracts.find((c) => c.companyId === otherId)!;
    const month = async (company: string, m: string, status: "approved" | "statement_uploaded", lines: [string, number][], current = true) => {
      const [pm] = await owner.db.insert(s.payrollMonth).values({ companyId: company, month: m, status }).onConflictDoNothing().returning();
      const pmId = pm?.id ?? (await owner.db.select().from(s.payrollMonth).where(eq(s.payrollMonth.month, m))).find((x) => x.companyId === company)!.id;
      const [st] = await owner.db.insert(s.payrollStatement).values({ companyId: company, payrollMonthId: pmId, fileName: "stat.xlsx", isCurrent: current, uploadedByName: "Furnizor", uploadedByRole: "provider" }).returning();
      await owner.db.insert(s.payrollStatementLine).values(lines.map(([contractId, totalCost], i) => ({ companyId: company, statementId: st.id, contractId, employeeNo: String(i), name: "X", totalCost })));
    };
    await month(companyId, "2026-10", "approved", [[ana.id, 7500], [bia.id, 5000]]);
    await month(companyId, "2026-11", "approved", [[ana.id, 7700], [bia.id, 5200]]);
    await month(companyId, "2026-11", "approved", [[ana.id, 99999]], false); // an earlier upload, replaced
    await month(companyId, "2026-12", "statement_uploaded", [[ana.id, 88888]]); // not approved yet
    await month(otherId, "2026-11", "approved", [[stranger.id, 77777]]);

    const year = await widgetData(hr("u1"), "cost_by_department", "year", TODAY);
    expect(year.series).toEqual([{ label: "Vânzări", value: 10000, value2: (12500 + 12900) / 2 }]);
    expect(year.seriesNames).toEqual(["Cost de bază (lei/lună)", "Cost real din state (lei/lună)"]);
    expect(year.note).toContain("octombrie 2026, noiembrie 2026");
    expect(year.sheet.rows).toEqual([{ label: "Vânzări", value: 10000, value2: 12700 }]);
    // "luna aceasta": the latest approved statement
    expect((await widgetData(hr("u1"), "cost_by_department", "month", TODAY)).series).toEqual([{ label: "Vânzări", value: 10000, value2: 12900 }]);
    expect((await widgetData(hr("u1"), "cost_by_center", "year", TODAY)).series).toEqual([{ label: "Fără centru de cost", value: 10000, value2: 12700 }]);
    // the other company sees only its own statement
    expect((await widgetData(hr("u1", otherId), "cost_by_department", "year", TODAY)).series).toEqual([{ label: "Fără departament", value: 9000, value2: 77777 }]);
  });

  it("missing data: active people of this company only, never the values", async () => {
    const d = await widgetData(hr("u1"), "missing_data", "year", TODAY);
    // the test hires have no ID document, address, IBAN, schedule, manager or emergency contact
    expect(d.kpi?.value).toBe("2");
    expect(d.list?.map((l) => l.primary)).toEqual(["Panou Ana", "Panou Bia"]);
    expect(d.list?.[0].secondary).toBe("Lipsește: act de identitate, adresă de domiciliu, IBAN, program de lucru, manager, contact de urgență");
    expect(d.list?.[0].href).toMatch(/^\/app\/employees\//);
    expect(JSON.stringify(d)).not.toContain("Străina");
    const other = await widgetData(hr("u1", otherId), "missing_data", "year", TODAY);
    expect(other.list?.map((l) => l.primary)).toEqual(["Panou Străina"]);
    expect(other.list?.[0].secondary).toContain("departament");
    await owner.db.update(s.person).set({ idSeries: "SB", idNumber: "1", domicileAddress: "Sibiu", iban: "RO49AAAA1B31007593840000", emergencyContactPhone: "0700" }).where(eq(s.person.firstName, "Ana"));
    const after = await widgetData(hr("u1"), "missing_data", "year", TODAY);
    // most gaps first
    expect(after.list?.map((l) => [l.primary, l.secondary])).toEqual([
      ["Panou Bia", "Lipsește: act de identitate, adresă de domiciliu, IBAN, program de lucru, manager, contact de urgență"],
      ["Panou Ana", "Lipsește: program de lucru, manager"],
    ]);
  });

  it("new indicators: averages and medical absenteeism of this company", async () => {
    const avg = await widgetData(hr("u1"), "averages", "year", TODAY);
    expect(avg.kpi?.value).toBe("0,8 ani");
    expect(avg.kpi?.hint).toBe("Vârsta medie: 34,8 ani");
    const abs = await widgetData(hr("u1"), "absenteeism", "year", TODAY);
    expect(abs.kpi?.value).toBe("0%");
    expect(abs.kpi?.hint).toBe("0 zile CM · 0 persoane");
  });

  it("every element computes, with an export sheet", async () => {
    const all = await dashboardData(hr("u1"), { period: "month", widgets: WIDGETS.map((w) => ({ key: w.key, chart: w.charts[0] })) }, TODAY);
    expect(all).toHaveLength(WIDGETS.length);
    for (const w of all) expect(w.data.sheet.columns.length).toBeGreaterThan(0);
  });
});
