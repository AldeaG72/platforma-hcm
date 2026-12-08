// The customizable HR dashboard against the test database (SPEC §6.16): own
// layout, company default for new users, data of the elements, HR only, isolation.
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
    expect((await widgetData(hr("u1"), "cost_by_department", "year", TODAY)).series).toEqual([{ label: "Vânzări", value: 10000 }]);
    const hires = await widgetData(hr("u1"), "hires_exits", "year", TODAY);
    expect(hires.series?.find((p) => p.label === "mar. 26")).toEqual({ label: "mar. 26", value: 2, value2: 0 });
    const trend = await widgetData(hr("u1"), "headcount_trend", "year", TODAY);
    expect(trend.series?.map((p) => p.value)).toEqual([0, 0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]);
  });

  it("every element computes, with an export sheet", async () => {
    const all = await dashboardData(hr("u1"), { period: "month", widgets: WIDGETS.map((w) => ({ key: w.key, chart: w.charts[0] })) }, TODAY);
    expect(all).toHaveLength(WIDGETS.length);
    for (const w of all) expect(w.data.sheet.columns.length).toBeGreaterThan(0);
  });
});
