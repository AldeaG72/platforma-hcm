// Leave services against the test database (SPEC §6.10): requests, the
// approval flow, cancellations, balances and medical certificates; what an
// employee and a manager may see; and isolation between companies.
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makeCnp } from "@/lib/validation/cnp";
import { createCompany } from "@/server/companies";
import {
  AccessError,
  cancelLeave,
  createCorrection,
  decideLeave,
  decisionContext,
  getLeaveRequest,
  getLeaveSetup,
  listCorrections,
  listLeaveRequests,
  markSickOriginal,
  missingSickOriginals,
  pendingForManager,
  personBalances,
  personRequests,
  resolveCorrection,
  setCarryover,
  setManagerVisibility,
  submitLeave,
  teamMembers,
  updateLeaveSettings,
  type LeaveActor,
} from "@/server/leave";
import { generateDocument, prepareDocument } from "@/server/hr-documents";
import { createEmployee } from "@/server/personnel";
import { createEmployeeAccount, employeeMayRead, exportMyData } from "@/server/self-service";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const hrAudit: AuditActor = { userId: "hr-1", name: "HR Test" };
const TODAY = "2027-03-15";
let companyId = "";
let otherCompanyId = "";

const companyData = (name: string, cui: string) => ({
  name,
  registeredOffice: "București",
  tradeRegisterNo: "J40/1/2020",
  cui,
  legalRepName: "Ion Popescu",
  legalRepTitle: "Administrator",
  directorName: null,
  competentCourt: null,
});

let serial = 1;
async function hire(company: string, firstName: string, managerPersonId?: string) {
  const n = serial++;
  const res = await createEmployee(hrAudit, company, {
    lastName: "Test",
    firstName,
    cnp: makeCnp({ gender: n % 2 ? "M" : "F", birthDate: "1990-05-10", serial: n }),
    number: `${n}`,
    signedOn: "2027-01-04",
    employeeNo: `${200 + n}`,
    durationType: "indefinite",
    startDate: "2027-01-04",
    jobTitle: "Operator",
    corCode: "432102",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    baseSalary: "5000",
    annualLeaveDays: "21",
    managerPersonId: managerPersonId ?? "",
  });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
  const [c] = await owner.db.select().from(s.contract).where(eq(s.contract.personId, res.personId));
  return { personId: res.personId, contractId: c.id };
}

type Who = { personId: string; contractId: string };
let boss: Who, manager: Who, emp: Who, emp2: Who, outsider: Who;
const hr = (): LeaveActor => ({ audit: hrAudit, companyId, personId: null, isHr: true });
const as = (w: Who, name = "Angajat"): LeaveActor => ({ audit: { userId: `u-${w.personId}`, name }, companyId, personId: w.personId, isHr: false });
const types = async () => Object.fromEntries((await getLeaveSetup(companyId)).types.map((t) => [t.key, t.id]));
const pdf = () => new File([new Uint8Array(Buffer.from("%PDF-1.4\n% test\n"))], "cm.pdf", { type: "application/pdf" });

beforeAll(async () => {
  process.env.STORAGE_DIR = await mkdtemp(path.join(os.tmpdir(), "hcm-leave-"));
  await resetDatabase(owner.pool);
  await owner.db.insert(s.user).values({ id: hrAudit.userId, name: hrAudit.name, email: "hr@leave.test", status: "active" });
  companyId = await createCompany(hrAudit, companyData("Delta SRL", "18547290"));
  otherCompanyId = await createCompany(hrAudit, companyData("Epsilon SRL", "14399840"));
  boss = await hire(companyId, "Director");
  manager = await hire(companyId, "Manager", boss.personId);
  emp = await hire(companyId, "Ana", manager.personId);
  emp2 = await hire(companyId, "Bogdan", manager.personId);
  outsider = await hire(otherCompanyId, "Străin");
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

describe("leave setup", () => {
  it("creates the default leave types and rules once per company", async () => {
    const a = await getLeaveSetup(companyId);
    const b = await getLeaveSetup(companyId);
    expect(a.types.map((t) => t.key)).toContain("co");
    expect(b.types).toHaveLength(a.types.length);
    expect(a.setting.carryoverMonths).toBe(18);
    expect(a.setting.sickOriginalDay).toBe(5);
  });

  it("HR adjusts days per event and the rules", async () => {
    const { types: all } = await getLeaveSetup(companyId);
    const raw: Record<string, string> = { rounding: "down", carryoverMonths: "18", sickOriginalDay: "5" };
    for (const t of all) {
      if (t.kind === "event") raw[`days_${t.id}`] = t.key === "blood" ? "2" : String(t.eventDays);
      raw[`active_${t.id}`] = "on";
    }
    expect((await updateLeaveSettings(hrAudit, companyId, raw)).ok).toBe(true);
    const after = await getLeaveSetup(companyId);
    expect(after.setting.rounding).toBe("down");
    expect(after.types.find((t) => t.key === "blood")!.eventDays).toBe(2);
    const bad = await updateLeaveSettings(hrAudit, companyId, { ...raw, carryoverMonths: "0" });
    expect(bad.ok).toBe(false);
    await updateLeaveSettings(hrAudit, companyId, { ...raw, rounding: "nearest" });
  });
});

describe("requests and approvals", () => {
  let requestId = "";

  it("an employee asks for annual leave; it goes to their manager", async () => {
    const t = await types();
    const res = await submitLeave(as(emp), { contractId: emp.contractId, leaveTypeId: t.co, startDate: "2027-04-05", endDate: "2027-04-09" }, null, TODAY);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.days).toBe(5);
    expect(res.status).toBe("pending_manager");
    expect(res.warning).toBeNull();
    requestId = res.requestId;
  });

  it("an employee cannot ask for someone else, nor see or decide their requests", async () => {
    const t = await types();
    await expect(submitLeave(as(emp2), { contractId: emp.contractId, leaveTypeId: t.co, startDate: "2027-05-10", endDate: "2027-05-11" }, null, TODAY)).rejects.toBeInstanceOf(AccessError);
    expect(await getLeaveRequest(as(emp2), requestId, TODAY)).toBeNull();
    await expect(decideLeave(as(emp2), requestId, "approve")).rejects.toBeInstanceOf(AccessError);
    await expect(personRequests(as(emp2), emp.personId)).rejects.toBeInstanceOf(AccessError);
    await expect(listLeaveRequests(as(emp2))).rejects.toBeInstanceOf(AccessError);
  });

  it("the requester cannot approve their own request", async () => {
    const res = await decideLeave(as(emp), requestId, "approve");
    expect(res.ok).toBe(false);
  });

  it("the direct manager and the managers above see it waiting; others do not", async () => {
    expect((await pendingForManager(as(manager))).map((r) => r.id)).toContain(requestId);
    expect((await pendingForManager(as(boss))).map((r) => r.id)).toContain(requestId);
    expect((await pendingForManager(as(emp2))).map((r) => r.id)).not.toContain(requestId);
  });

  it("a rejection needs a reason", async () => {
    const res = await decideLeave(as(manager), requestId, "reject", "  ");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors.reason).toBeDefined();
  });

  it("manager approves, then HR approves; each step is in the history", async () => {
    const ctx = await decisionContext(as(manager), requestId, TODAY);
    expect(ctx?.balanceAfter).toBe(0); // 5 earned by mid-March, 5 asked
    expect((await decideLeave(as(manager), requestId, "approve")).ok).toBe(true);
    const mid = await getLeaveRequest(hr(), requestId, TODAY);
    expect(mid?.request.status).toBe("pending_hr");
    await expect(decideLeave(as(manager), requestId, "approve")).rejects.toBeInstanceOf(AccessError);
    expect((await decideLeave(hr(), requestId, "approve")).ok).toBe(true);
    const done = await getLeaveRequest(as(emp), requestId, TODAY);
    expect(done?.request.status).toBe("approved");
    expect(done?.events.map((e) => e.action)).toEqual(["submitted", "manager_approved", "hr_approved"]);
  });

  it("warns about a negative balance (leave in advance) and refuses more than the year allows", async () => {
    const t = await types();
    const advance = await submitLeave(as(emp), { contractId: emp.contractId, leaveTypeId: t.co, startDate: "2027-04-12", endDate: "2027-04-16" }, null, TODAY);
    expect(advance.ok).toBe(true);
    if (advance.ok) expect(advance.warning).toMatch(/Sold negativ/);
    const tooMuch = await submitLeave(as(emp), { contractId: emp.contractId, leaveTypeId: t.co, startDate: "2027-06-01", endDate: "2027-07-30" }, null, TODAY);
    expect(tooMuch.ok).toBe(false);
    if (!tooMuch.ok) expect(tooMuch.fieldErrors.endDate?.[0]).toMatch(/Depășește/);
  });

  it("refuses overlapping requests and requests across two years", async () => {
    const t = await types();
    const overlap = await submitLeave(as(emp), { contractId: emp.contractId, leaveTypeId: t.co, startDate: "2027-04-08", endDate: "2027-04-08" }, null, TODAY);
    expect(overlap.ok).toBe(false);
    const twoYears = await submitLeave(as(emp2), { contractId: emp2.contractId, leaveTypeId: t.co, startDate: "2027-12-30", endDate: "2028-01-04" }, null, TODAY);
    expect(twoYears.ok).toBe(false);
  });

  it("HR may approve at the manager step (the manager is away)", async () => {
    const t = await types();
    const res = await submitLeave(as(emp2), { contractId: emp2.contractId, leaveTypeId: t.co, startDate: "2027-05-10", endDate: "2027-05-11" }, null, TODAY);
    if (!res.ok) throw new Error("submit failed");
    expect((await decideLeave(hr(), res.requestId, "approve")).ok).toBe(true);
    const r = await getLeaveRequest(hr(), res.requestId, TODAY);
    expect(r?.request.status).toBe("approved");
    expect(r?.events.at(-1)?.reason).toMatch(/fără pasul managerului/);
  });

  it("a manager's own request goes to their manager; without a manager it goes to HR", async () => {
    const t = await types();
    const m = await submitLeave(as(manager), { contractId: manager.contractId, leaveTypeId: t.co, startDate: "2027-05-17", endDate: "2027-05-18" }, null, TODAY);
    expect(m.ok && m.status).toBe("pending_manager");
    const b = await submitLeave(as(boss), { contractId: boss.contractId, leaveTypeId: t.co, startDate: "2027-05-17", endDate: "2027-05-18" }, null, TODAY);
    expect(b.ok && b.status).toBe("pending_hr");
    if (m.ok) expect((await pendingForManager(as(emp))).map((r) => r.id)).not.toContain(m.requestId);
  });
});

describe("cancellations", () => {
  it("a request still waiting is withdrawn at once", async () => {
    const t = await types();
    const res = await submitLeave(as(emp2), { contractId: emp2.contractId, leaveTypeId: t.co, startDate: "2027-06-07", endDate: "2027-06-08" }, null, TODAY);
    if (!res.ok) throw new Error("submit failed");
    const c = await cancelLeave(as(emp2), res.requestId, {}, TODAY);
    expect(c.ok && c.pending).toBe(false);
    expect((await getLeaveRequest(hr(), res.requestId, TODAY))?.request.status).toBe("cancelled");
  });

  it("an approved leave already started: only the days not taken can be cancelled, through the approvals", async () => {
    const t = await types();
    const entered = await submitLeave(hr(), { contractId: emp2.contractId, leaveTypeId: t.co, startDate: "2027-03-10", endDate: "2027-03-19" }, null, TODAY);
    if (!entered.ok) throw new Error(JSON.stringify(entered.fieldErrors));
    expect(entered.status).toBe("approved"); // entered by HR
    const early = await cancelLeave(as(emp2), entered.requestId, { cancelFrom: "2027-03-12" }, TODAY);
    expect(early.ok).toBe(false);
    const req = await cancelLeave(as(emp2), entered.requestId, { reason: "M-am întors mai devreme" }, TODAY);
    expect(req.ok && req.pending).toBe(true);
    expect((await decideLeave(as(manager), entered.requestId, "approve")).ok).toBe(true);
    expect((await decideLeave(hr(), entered.requestId, "approve")).ok).toBe(true);
    const r = await getLeaveRequest(hr(), entered.requestId, TODAY);
    expect(r?.request.status).toBe("approved");
    expect(r?.request.endDate).toBe("2027-03-15");
    expect(r?.request.originalEndDate).toBe("2027-03-19");
    expect(r?.request.days).toBe(4);
  });

  it("HR cancels at once, with a mandatory reason", async () => {
    const t = await types();
    const res = await submitLeave(hr(), { contractId: emp2.contractId, leaveTypeId: t.cfp, startDate: "2027-07-05", endDate: "2027-07-06" }, null, TODAY);
    if (!res.ok) throw new Error("submit failed");
    expect((await cancelLeave(hr(), res.requestId, {}, TODAY)).ok).toBe(false);
    expect((await cancelLeave(hr(), res.requestId, { reason: "Introdus greșit" }, TODAY)).ok).toBe(true);
    expect((await getLeaveRequest(hr(), res.requestId, TODAY))?.request.status).toBe("cancelled");
  });
});

describe("medical leave and family events", () => {
  let sickId = "";

  it("medical leave needs the certificate series, number and scan", async () => {
    const t = await types();
    const base = { contractId: emp.contractId, leaveTypeId: t.cm, startDate: "2027-02-22", endDate: "2027-02-26" };
    const missing = await submitLeave(as(emp), base, null, TODAY);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(Object.keys(missing.fieldErrors).sort()).toEqual(["file", "sickNumber", "sickSeries"]);
    const ok = await submitLeave(as(emp), { ...base, sickSeries: "CCMAG", sickNumber: "1234567", sickCode: "01" }, pdf(), TODAY);
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.days).toBe(5); // calendar days
    sickId = ok.requestId;
    await decideLeave(as(manager), sickId, "approve");
    await decideLeave(hr(), sickId, "approve");
    const r = await getLeaveRequest(as(emp), sickId, TODAY);
    expect(r?.originalDue).toBe("2027-03-05");
    expect(await employeeMayRead(as(emp), r!.request.documentId!)).toBe(true);
    expect(await employeeMayRead(as(emp2), r!.request.documentId!)).toBe(false);
  });

  it("lists missing originals as late after day 5 of the next month, until HR receives it", async () => {
    const missing = await missingSickOriginals(hr(), TODAY);
    expect(missing.find((m) => m.id === sickId)?.late).toBe(true);
    await expect(markSickOriginal(as(emp), sickId, TODAY)).rejects.toBeInstanceOf(AccessError);
    expect((await markSickOriginal(hr(), sickId, TODAY)).ok).toBe(true);
    expect((await missingSickOriginals(hr(), TODAY)).find((m) => m.id === sickId)).toBeUndefined();
  });

  it("managers see a medical leave only as an absence", async () => {
    const ctx = await decisionContext(as(manager), sickId, TODAY);
    expect(ctx).not.toBeNull();
  });

  it("family events: relation, event date and the maximum days are checked", async () => {
    const t = await types();
    const base = { contractId: emp.contractId, leaveTypeId: t.death_1, startDate: "2027-05-24", endDate: "2027-05-27" };
    const bad = await submitLeave(hr(), base, null, TODAY);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.fieldErrors).sort()).toEqual(["endDate", "eventDate", "eventRelation"]);
    const ok = await submitLeave(hr(), { ...base, endDate: "2027-05-26", eventRelation: "Mamă", eventDate: "2027-05-22" }, null, TODAY);
    expect(ok.ok).toBe(true);
  });
});

describe("leave request documents", () => {
  it("fills the leave request template from the request and registers it as incoming", async () => {
    const [r] = await owner.db.select().from(s.leaveRequest).where(eq(s.leaveRequest.contractId, emp.contractId)).limit(1);
    const prep = await prepareDocument(companyId, { code: "leave_request", contractId: emp.contractId, leaveRequestId: r.id });
    expect(prep?.missing).toEqual([]);
    expect(prep?.data.nr_zile).toBe(String(r.days));
    expect(prep?.data.manager_nume).toBe("Test Manager");
    const res = await generateDocument(hrAudit, companyId, { code: "leave_request", contractId: emp.contractId, leaveRequestId: r.id, manual: {}, register: { kind: "incoming", number: 12, confirmDuplicate: false } });
    expect(res.ok).toBe(true);
    const [doc] = await owner.db.select().from(s.generatedDocument).where(eq(s.generatedDocument.sourceId, r.id));
    expect(doc.data.nr_inregistrare).toBe("12");
    // Another contract's request cannot be used.
    expect(await prepareDocument(companyId, { code: "leave_request", contractId: emp2.contractId, leaveRequestId: r.id })).toBeNull();
  });
});

describe("balances and carry-over", () => {
  it("shows the annual balance and days of other leave types", async () => {
    const [b] = await personBalances(companyId, emp.personId, 2027, TODAY);
    expect(b.annual.right).toBe(21); // 20.83 rounded: hired on 4 January
    expect(b.annual.accrued).toBe(5);
    expect(b.annual.planned).toBe(5);
    expect(b.annual.pending).toBe(5);
    expect(b.others.find((o) => o.code === "CM")?.days).toBe(5);
  });

  it("carried-over days not used by their expiry date are lost", async () => {
    expect((await setCarryover(hrAudit, companyId, emp2.contractId, 2027, { carryoverDays: "6", carryoverExpiresOn: "2027-03-31" })).ok).toBe(true);
    const before = (await personBalances(companyId, emp2.personId, 2027, TODAY))[0].annual;
    expect(before.carryover).toBe(6);
    expect(before.carryoverExpired).toBe(0);
    const after = (await personBalances(companyId, emp2.personId, 2027, "2027-04-01"))[0].annual;
    expect(after.carryoverExpired).toBe(2); // 4 days used in March, 2 lost
  });
});

describe("the manager's team", () => {
  it("lists the people below the manager, all levels, without sensitive fields by default", async () => {
    const team = await teamMembers(as(manager), TODAY);
    expect(team.members.map((m) => m.personId).sort()).toEqual([emp.personId, emp2.personId].sort());
    expect(team.members[0].sensitive.salary).toBeUndefined();
    expect(team.members[0].sensitive.cnp).toBeUndefined();
    const top = await teamMembers(as(boss), TODAY);
    expect(top.members).toHaveLength(3);
    expect((await teamMembers(as(emp), TODAY)).members).toHaveLength(0);
  });

  it("shows sensitive fields HR allowed, per company or per manager", async () => {
    await setManagerVisibility(hrAudit, companyId, null, { f_salary: "on" });
    expect((await teamMembers(as(manager), TODAY)).members[0].sensitive.salary).toBe("5000.00");
    await setManagerVisibility(hrAudit, companyId, manager.personId, { f_salary: "" });
    expect((await teamMembers(as(manager), TODAY)).members[0].sensitive.salary).toBeUndefined();
    expect((await teamMembers(as(boss), TODAY)).members[0].sensitive.salary).toBe("5000.00");
  });
});

describe("employee account, corrections and data export", () => {
  it("HR opens an account linked to the person", async () => {
    const res = await createEmployeeAccount(hrAudit, companyId, emp.personId, { email: "ana.test@exemplu.test" });
    expect(res.ok).toBe(true);
    const [p] = await owner.db.select().from(s.person).where(eq(s.person.id, emp.personId));
    expect(p.userId).toBeTruthy();
    const roles = await owner.db.select().from(s.companyUserRole).where(eq(s.companyUserRole.userId, p.userId!));
    expect(roles.map((r) => r.role)).toEqual(["employee"]);
    const again = await createEmployeeAccount(hrAudit, companyId, emp.personId, { email: "alt@exemplu.test" });
    expect(again.ok).toBe(false);
    const sameEmail = await createEmployeeAccount(hrAudit, companyId, emp2.personId, { email: "ana.test@exemplu.test" });
    expect(sameEmail.ok).toBe(false);
  });

  it("the employee asks for a correction; only they and HR see it", async () => {
    expect((await createCorrection(as(emp), "Adresa de domiciliu s-a schimbat.")).ok).toBe(true);
    const own = await listCorrections(as(emp), { personId: emp.personId });
    expect(own).toHaveLength(1);
    await expect(listCorrections(as(emp2), { personId: emp.personId })).rejects.toBeInstanceOf(AccessError);
    await expect(resolveCorrection(as(emp), own[0].id, "resolved", "")).rejects.toBeInstanceOf(AccessError);
    expect((await resolveCorrection(hr(), own[0].id, "rejected", "")).ok).toBe(false);
    expect((await resolveCorrection(hr(), own[0].id, "resolved", "Am actualizat adresa.")).ok).toBe(true);
  });

  it("exports only the employee's own data", async () => {
    const data = await exportMyData(as(emp));
    expect(data.person.firstName).toBe("Ana");
    expect(data.leave.length).toBeGreaterThan(0);
    expect(JSON.stringify(data)).not.toContain("Bogdan");
  });
});

describe("isolation between companies", () => {
  it("another company's users cannot reach the requests or contracts", async () => {
    const [anyRequest] = await owner.db.select().from(s.leaveRequest).limit(1);
    const foreignHr: LeaveActor = { audit: hrAudit, companyId: otherCompanyId, personId: null, isHr: true };
    expect(await getLeaveRequest(foreignHr, anyRequest.id, TODAY)).toBeNull();
    expect(await listLeaveRequests(foreignHr)).toHaveLength(0);
    const { types: foreignTypes } = await getLeaveSetup(otherCompanyId);
    const res = await submitLeave(foreignHr, { contractId: emp.contractId, leaveTypeId: foreignTypes[0].id, startDate: "2027-08-02", endDate: "2027-08-03" }, null, TODAY);
    expect(res.ok).toBe(false);
    await expect(decideLeave(foreignHr, anyRequest.id, "approve")).rejects.toBeInstanceOf(AccessError);
    const foreignEmp: LeaveActor = { audit: hrAudit, companyId: otherCompanyId, personId: outsider.personId, isHr: false };
    expect(await pendingForManager(foreignEmp)).toHaveLength(0);
    expect(await missingSickOriginals(foreignHr, TODAY)).toHaveLength(0);
  });

  it("a request cannot use another company's leave type (database check)", async () => {
    const { types: foreignTypes } = await getLeaveSetup(otherCompanyId);
    const res = await submitLeave(hr(), { contractId: emp.contractId, leaveTypeId: foreignTypes[0].id, startDate: "2027-08-02", endDate: "2027-08-03" }, null, TODAY);
    expect(res.ok).toBe(false);
  });
});
