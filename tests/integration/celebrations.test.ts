// Birthdays and work anniversaries: only people who agreed, only their company,
// never the birth year; the choice is the person's own and is logged.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makeCnp } from "@/lib/validation/cnp";
import { companyCelebrations, myCelebrationsConsent, setCelebrationsConsent } from "@/server/celebrations";
import { createCompany } from "@/server/companies";
import { AccessError, type LeaveActor } from "@/server/leave";
import { createEmployee } from "@/server/personnel";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const admin: AuditActor = { userId: "admin-cel", name: "Admin" };
const TODAY = "2026-12-08";
let companyId = "";
let otherId = "";
const ids: Record<string, string> = {};

const companyData = (name: string, cui: string) => ({ name, registeredOffice: "Sibiu", tradeRegisterNo: "J32/1/2021", cui, legalRepName: "Ion Pop", legalRepTitle: "Administrator", directorName: null, competentCourt: null });

let serial = 1;
async function hire(company: string, firstName: string, birthDate: string, startDate: string) {
  const n = serial++;
  const res = await createEmployee(admin, company, {
    lastName: "Festiv",
    firstName,
    cnp: makeCnp({ gender: "F", birthDate, serial: 700 + n }),
    number: `F${n}`,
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
  });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
  const [p] = await owner.db.select().from(s.person).where(eq(s.person.firstName, firstName));
  ids[firstName] = p.id;
}

const as = (name: string, company = companyId): LeaveActor => ({ audit: { userId: `u-${name}`, name }, companyId: company, personId: ids[name], isHr: false });

beforeAll(async () => {
  await resetDatabase(owner.pool);
  companyId = await createCompany(admin, companyData("Festiv SRL", "18547290"));
  otherId = await createCompany(admin, companyData("Alt Festiv SRL", "14399840"));
  await hire(companyId, "Ana", "1990-12-20", "2026-03-02");
  await hire(companyId, "Bia", "1991-12-15", "2020-12-10");
  await hire(otherId, "Străina", "1992-12-12", "2019-12-09");
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("celebrations", () => {
  it("nobody is shown without consent", async () => {
    expect(await companyCelebrations(as("Ana"), TODAY)).toEqual([]);
    expect(await myCelebrationsConsent(as("Ana"))).toBe(false);
  });

  it("after consent: own company only, no birth year, the change is logged", async () => {
    await setCelebrationsConsent(as("Ana"), true);
    await setCelebrationsConsent(as("Bia"), true);
    await setCelebrationsConsent(as("Străina", otherId), true);
    const list = await companyCelebrations(as("Ana"), TODAY);
    expect(list).toEqual([
      { personId: ids.Bia, name: "Bia Festiv", kind: "work", date: "2026-12-10", years: 6 },
      { personId: ids.Bia, name: "Bia Festiv", kind: "birthday", date: "2026-12-15" },
      { personId: ids.Ana, name: "Ana Festiv", kind: "birthday", date: "2026-12-20" },
    ]);
    expect(JSON.stringify(list)).not.toContain("1991");
    expect(JSON.stringify(list)).not.toContain("Străina");
    expect((await companyCelebrations(as("Străina", otherId), TODAY)).map((c) => c.name)).toEqual(["Străina Festiv", "Străina Festiv"]);
    const audit = await owner.db.select().from(s.auditLog).where(eq(s.auditLog.action, "person.celebrations_consent_given"));
    expect(audit).toHaveLength(3);
  });

  it("withdrawing consent hides the person again", async () => {
    await setCelebrationsConsent(as("Bia"), false);
    expect((await companyCelebrations(as("Ana"), TODAY)).map((c) => c.name)).toEqual(["Ana Festiv"]);
  });

  it("a user without a person in the company cannot read or set it", async () => {
    const stranger: LeaveActor = { audit: { userId: "x", name: "X" }, companyId, personId: null, isHr: false };
    await expect(companyCelebrations(stranger, TODAY)).rejects.toBeInstanceOf(AccessError);
    await expect(setCelebrationsConsent(stranger, true)).rejects.toBeInstanceOf(AccessError);
  });
});
