// Timesheet and monthly variables against the test database (SPEC §6.11,
// §6.12): generation from schedule, leave, holidays and contract dates; what a
// manager may enter; HR validation and locking; corrections; exports; meal
// tickets; variables with import and the bonus decision; isolation.
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import type { AuditActor } from "@/lib/audit";
import { makeCnp } from "@/lib/validation/cnp";
import { createCompany } from "@/server/companies";
import { AccessError, getLeaveSetup, submitLeave, type LeaveActor } from "@/server/leave";
import { createEmployee, createSchedule } from "@/server/personnel";
import { exportTimesheet, getContractMonth, getTimesheet, getTimesheetSetting, lateCorrections, mealTickets, saveContractMonth, saveTimesheetSetting, validateTimesheet } from "@/server/timesheet";
import { addVariable, bonusDecision, bonusDecisionPreview, deleteVariable, importVariables, variablesPage, variablesTemplate, variablesWorkbook } from "@/server/variables";
import { ownerDb, resetDatabase } from "../support/owner-db";

const owner = ownerDb();
const hrAudit: AuditActor = { userId: "hr-ts", name: "HR Pontaj" };
const MONTH = "2027-03";
let companyId = "";
let otherCompanyId = "";

const companyData = (name: string, cui: string) => ({
  name,
  registeredOffice: "Cluj-Napoca",
  tradeRegisterNo: "J12/1/2020",
  cui,
  legalRepName: "Maria Ionescu",
  legalRepTitle: "Administrator",
  directorName: null,
  competentCourt: null,
});

let serial = 1;
async function hire(company: string, firstName: string, extra: Record<string, string> = {}) {
  const n = serial++;
  const res = await createEmployee(hrAudit, company, {
    lastName: "Pontaj",
    firstName,
    cnp: makeCnp({ gender: n % 2 ? "M" : "F", birthDate: "1991-04-12", serial: 300 + n }),
    number: `T${n}`,
    signedOn: "2027-01-04",
    employeeNo: `${500 + n}`,
    durationType: "indefinite",
    startDate: "2027-01-04",
    jobTitle: "Operator",
    corCode: "432102",
    functionType: "execution",
    normType: "full",
    workMode: "office",
    baseSalary: "5000",
    annualLeaveDays: "21",
    managerPersonId: "",
    ...extra,
  });
  if (!res.ok) throw new Error(JSON.stringify(res.fieldErrors));
  const [c] = await owner.db.select().from(s.contract).where(eq(s.contract.personId, res.personId));
  return { personId: res.personId, contractId: c.id, employeeNo: c.employeeNo };
}

type Who = Awaited<ReturnType<typeof hire>>;
let boss: Who, ana: Who, bogdan: Who, cristi: Who, outsider: Who;
const hr = (company = companyId): LeaveActor => ({ audit: hrAudit, companyId: company, personId: null, isHr: true });
const as = (w: Who, name = "Manager"): LeaveActor => ({ audit: { userId: `u-${w.personId}`, name }, companyId, personId: w.personId, isHr: false });

beforeAll(async () => {
  process.env.STORAGE_DIR = await mkdtemp(path.join(os.tmpdir(), "hcm-ts-"));
  await resetDatabase(owner.pool);
  await owner.db.insert(s.user).values({ id: hrAudit.userId, name: hrAudit.name, email: "hr@ts.test", status: "active" });
  companyId = await createCompany(hrAudit, companyData("Zeta Logistic SRL", "18547290"));
  otherCompanyId = await createCompany(hrAudit, companyData("Eta Prod SRL", "14399840"));
  boss = await hire(companyId, "Șef");
  ana = await hire(companyId, "Ana", { managerPersonId: boss.personId, mealTicketValue: "40" });
  bogdan = await hire(companyId, "Bogdan", { managerPersonId: boss.personId, mealTicketValue: "40" });
  cristi = await hire(companyId, "Cristi");
  outsider = await hire(otherCompanyId, "Străin");
});

afterAll(async () => {
  await owner.pool.end();
  await closeDb();
});

const rowOf = async (actor: LeaveActor, who: Who) => (await getTimesheet(actor, MONTH)).rows.find((r) => r.contractId === who.contractId)!;
const dayOf = (row: { days: { date: string }[] }, d: string) => row.days.find((x) => x.date === `${MONTH}-${d}`) as ReturnType<typeof Object> & { code: string | null; hours: number; overtime: number };

describe("generation", () => {
  it("builds the month from the schedule: hours on working days, empty weekends, approved leave codes", async () => {
    const types = Object.fromEntries((await getLeaveSetup(companyId)).types.map((t) => [t.key, t.id]));
    const res = await submitLeave(hr(), { contractId: ana.contractId, leaveTypeId: types.co, startDate: "2027-03-15", endDate: "2027-03-17" }, null, "2027-03-01");
    expect(res.ok).toBe(true);
    const row = await rowOf(hr(), ana);
    expect(dayOf(row, "01")).toMatchObject({ code: null, hours: 8 });
    expect(dayOf(row, "06")).toMatchObject({ code: null, hours: 0 });
    expect(dayOf(row, "16")).toMatchObject({ code: "CO", hours: 0 });
    // March 2027: 23 working days, 3 of them CO
    expect(row.totals).toMatchObject({ normDays: 23, workedDays: 20, workedHours: 160, codes: { CO: 3 }, mealTickets: 20, mealTicketsValue: 800 });
    expect((await rowOf(hr(), cristi)).totals.mealTickets).toBe(0);
  });

  it("days after the end of a fixed-term contract stay empty; a transfer keeps the department per day", async () => {
    await owner.db.update(s.contract).set({ durationType: "fixed", endDate: "2027-03-19", fixedTermReason: "Test" }).where(eq(s.contract.id, cristi.contractId));
    const [d1] = await owner.db.insert(s.department).values({ companyId, name: "Depozit" }).returning();
    const [d2] = await owner.db.insert(s.department).values({ companyId, name: "Livrări" }).returning();
    await owner.db.update(s.contract).set({ departmentId: d2.id }).where(eq(s.contract.id, bogdan.contractId));
    await owner.db.insert(s.contractChange).values({ companyId, contractId: bogdan.contractId, field: "departmentId", oldValue: d1.id, newValue: d2.id, effectiveDate: "2027-03-10", status: "applied", createdByName: "HR" });
    const cr = await rowOf(hr(), cristi);
    expect(dayOf(cr, "22")).toMatchObject({ employed: false, hours: 0 });
    expect(cr.totals.workedDays).toBe(15);
    const days = await owner.db.select().from(s.timesheetDay).where(eq(s.timesheetDay.contractId, bogdan.contractId));
    expect(days.find((d) => d.date === "2027-03-09")!.departmentId).toBe(d1.id);
    expect(days.find((d) => d.date === "2027-03-10")!.departmentId).toBe(d2.id);
    const filtered = await getTimesheet(hr(), MONTH, { departmentId: d1.id });
    expect(filtered.rows.map((r) => r.contractId)).toEqual([bogdan.contractId]);
  });

  it("a shift schedule plans the cycle and leave counts only the shift days", async () => {
    const res = await createSchedule(hrAudit, companyId, { name: "Ture 12/24", kind: "shifts", hoursPerDay: "12", cycle: "07:00-19:00\n19:00-07:00\nL\nL", cycleStart: "2027-03-01" });
    expect(res.ok).toBe(true);
    const [sch] = await owner.db.select().from(s.workSchedule).where(and(eq(s.workSchedule.companyId, companyId), eq(s.workSchedule.name, "Ture 12/24")));
    const shift = await hire(companyId, "Dan", { workScheduleId: sch.id });
    const row = await rowOf(hr(), shift);
    expect(dayOf(row, "01")).toMatchObject({ hours: 12 });
    expect(dayOf(row, "02")).toMatchObject({ hours: 12, night: 8 });
    expect(dayOf(row, "03")).toMatchObject({ hours: 0 });
    expect(dayOf(row, "07")).toMatchObject({ hours: 0 }); // Sunday: rest day in the cycle (day 3 of the 2nd round)
    expect(dayOf(row, "06")).toMatchObject({ hours: 12, weekendHoliday: 12 }); // Saturday night shift
    const types = Object.fromEntries((await getLeaveSetup(companyId)).types.map((t) => [t.key, t.id]));
    const leave = await submitLeave(hr(), { contractId: shift.contractId, leaveTypeId: types.co, startDate: "2027-03-09", endDate: "2027-03-12" }, null, "2027-03-01");
    expect(leave.ok && leave.days).toBe(2); // 9 and 10 are shifts, 11 and 12 rest days
  });
});

describe("entries, validation and locking", () => {
  it("the manager sees only their people (not themselves) and enters unexcused absences and overtime", async () => {
    const team = await getTimesheet(as(boss), MONTH);
    expect(team.rows.map((r) => r.contractId).sort()).toEqual([ana.contractId, bogdan.contractId].sort());
    await expect(getContractMonth(as(boss), MONTH, cristi.contractId)).rejects.toBeInstanceOf(AccessError);
    await expect(getTimesheet(as(ana, "Ana"), MONTH)).rejects.toBeInstanceOf(AccessError);
    const res = await saveContractMonth(as(boss), MONTH, ana.contractId, { code_2: "NE", ot_3: "2", otm_3: "time_off", night_4: "1,5" });
    expect(res).toEqual({ ok: true, changed: 3 });
    const forbidden = await saveContractMonth(as(boss), MONTH, ana.contractId, { code_5: "CM" });
    expect(forbidden.ok).toBe(false);
    // HR-only fields sent by a manager are ignored.
    expect(await saveContractMonth(as(boss), MONTH, ana.contractId, { hours_8: "3" })).toEqual({ ok: true, changed: 0 });
    const bad = await saveContractMonth(hr(), MONTH, ana.contractId, { hours_8: "30", start_8: "25:00" });
    expect(!bad.ok && bad.fieldErrors).toMatchObject({ hours_8: ["Între 0 și 24."], start_8: ["Ora în formatul HH:MM."] });
    const row = await rowOf(hr(), ana);
    expect(dayOf(row, "02")).toMatchObject({ code: "NE", hours: 0 });
    expect(dayOf(row, "03")).toMatchObject({ hours: 8, overtime: 2 });
    expect(row.totals).toMatchObject({ unexcused: 1, overtimeTimeOff: 2, workedDays: 19, mealTickets: 19 });
    const detail = await getContractMonth(hr(), MONTH, ana.contractId);
    expect(detail?.history.map((h) => h.date)).toEqual(["2027-03-02", "2027-03-03", "2027-03-04"]);
    expect(detail?.history[0].byRole).toBe("manager");
  });

  it("entries survive regeneration when new leave is approved", async () => {
    const types = Object.fromEntries((await getLeaveSetup(companyId)).types.map((t) => [t.key, t.id]));
    await submitLeave(hr(), { contractId: ana.contractId, leaveTypeId: types.co, startDate: "2027-03-22", endDate: "2027-03-22" }, null, "2027-03-01");
    const row = await rowOf(hr(), ana);
    expect(dayOf(row, "22").code).toBe("CO");
    expect(dayOf(row, "02").code).toBe("NE");
  });

  it("individual schedules: a warning until the month is planned; the plan drives the generated hours", async () => {
    const res = await createSchedule(hrAudit, companyId, { name: "Individual", kind: "individual", hoursPerDay: "8" });
    expect(res.ok).toBe(true);
    const [sch] = await owner.db.select().from(s.workSchedule).where(and(eq(s.workSchedule.companyId, companyId), eq(s.workSchedule.name, "Individual")));
    const eva = await hire(companyId, "Eva", { workScheduleId: sch.id, managerPersonId: boss.personId });
    const before = await validateTimesheet(hr(), MONTH, false);
    expect(before.ok).toBe(false);
    expect(!before.ok && before.warnings?.join(" ")).toContain("Programul individual al lunii nu este completat.");
    const plan = await saveContractMonth(as(boss), MONTH, eva.contractId, { plan_1: "10", pstart_1: "08:00", pend_1: "18:00", plan_2: "6", pstart_2: "14:00" });
    expect(plan.ok).toBe(true);
    const row = await rowOf(hr(), eva);
    expect(dayOf(row, "01")).toMatchObject({ hours: 10 });
    expect(dayOf(row, "02")).toMatchObject({ hours: 6 });
    expect(row.totals.normDays).toBe(2);
    expect(row.warnings).toEqual([]);
  });

  it("automatic close: after the day HR chose, managers can no longer change the month; HR still can", async () => {
    await expect(saveTimesheetSetting(as(boss), { managerCloseDay: "3" })).rejects.toBeInstanceOf(AccessError);
    expect((await saveTimesheetSetting(hr(), { managerCloseDay: "31" })).ok).toBe(false);
    expect(await saveTimesheetSetting(hr(), { managerCloseDay: "3" })).toEqual({ ok: true });
    expect((await getTimesheetSetting(hr())).managerCloseDay).toBe(3);
    // isolation: the other company keeps no automatic close
    expect((await getTimesheetSetting(hr(otherCompanyId))).managerCloseDay).toBeNull();
    // 2 April: still open for the manager
    expect((await saveContractMonth(as(boss), MONTH, ana.contractId, { note_12: "Înainte" }, "2027-04-02")).ok).toBe(true);
    expect((await getTimesheet(as(boss), MONTH, {}, "2027-04-02")).managerClose).toEqual({ date: "2027-04-03", closed: false });
    // 3 April: closed for the manager, open for HR
    const closed = await saveContractMonth(as(boss), MONTH, ana.contractId, { note_12: "După" }, "2027-04-03");
    expect(!closed.ok && closed.message).toContain("03.04.2027");
    expect((await getContractMonth(as(boss), MONTH, ana.contractId, "2027-04-03"))?.canEdit).toBe(false);
    expect((await saveContractMonth(hr(), MONTH, ana.contractId, { note_12: "HR" }, "2027-04-03")).ok).toBe(true);
    const audit = await owner.db.select().from(s.auditLog).where(eq(s.auditLog.action, "timesheet.settings_updated"));
    expect(audit).toHaveLength(1);
    // switched off again
    expect(await saveTimesheetSetting(hr(), { managerCloseDay: "" })).toEqual({ ok: true });
    expect((await getTimesheet(as(boss), MONTH, {}, "2027-04-20")).managerClose).toBeNull();
  });

  it("HR validates the month: managers can no longer change it, HR corrects with a reason, kept in history", async () => {
    await expect(validateTimesheet(as(boss), MONTH, true)).rejects.toBeInstanceOf(AccessError);
    expect(await validateTimesheet(hr(), MONTH, true)).toEqual({ ok: true });
    expect((await validateTimesheet(hr(), MONTH, true)).ok).toBe(false);
    const locked = await saveContractMonth(as(boss), MONTH, ana.contractId, { ot_9: "1" });
    expect(locked.ok).toBe(false);
    const noReason = await saveContractMonth(hr(), MONTH, ana.contractId, { ot_9: "1" });
    expect(!noReason.ok && noReason.fieldErrors.reason).toBeTruthy();
    const ok = await saveContractMonth(hr(), MONTH, ana.contractId, { ot_9: "1", reason: "Ore suplimentare raportate târziu" });
    expect(ok.ok).toBe(true);
    const late = await lateCorrections(hr(), MONTH);
    expect(late).toHaveLength(1);
    expect(late[0].reason).toBe("Ore suplimentare raportate târziu");
    const audit = await owner.db.select().from(s.auditLog).where(eq(s.auditLog.action, "timesheet.corrected"));
    expect(audit).toHaveLength(1);
    // A validated month no longer follows later leave.
    const types = Object.fromEntries((await getLeaveSetup(companyId)).types.map((t) => [t.key, t.id]));
    await submitLeave(hr(), { contractId: bogdan.contractId, leaveTypeId: types.co, startDate: "2027-03-29", endDate: "2027-03-29" }, null, "2027-03-01");
    expect(dayOf(await rowOf(hr(), bogdan), "29").code).toBeNull();
  });
});

describe("exports and meal tickets", () => {
  const load = async (bytes: Buffer) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    return wb;
  };

  it("classic timesheet: one row per contract, codes and totals", async () => {
    const res = await exportTimesheet(hr(), MONTH, { format: "classic" });
    if ("error" in res) throw new Error(res.error);
    expect(res.fileName).toBe("Pontaj_2027-03.xlsx");
    const ws = (await load(res.bytes)).getWorksheet("Pontaj")!;
    const values: string[] = [];
    ws.eachRow((r) => values.push((r.values as unknown[]).join("|")));
    expect(values.join("\n")).toContain("Pontaj Ana");
    expect(values.join("\n")).toContain("NE");
    expect(values.join("\n")).toContain("Validat de HR");
  });

  it("attendance sheet: check-in and check-out from the schedule for each day", async () => {
    const res = await exportTimesheet(hr(), MONTH, { format: "attendance", contractId: ana.contractId });
    if ("error" in res) throw new Error(res.error);
    const wb = await load(res.bytes);
    expect(wb.worksheets).toHaveLength(1);
    const text: string[] = [];
    wb.worksheets[0].eachRow((r) => text.push((r.values as unknown[]).join("|")));
    expect(text.join("\n")).toContain("Condică de prezență");
    expect(text.join("\n")).toContain("Semnătura");
    expect(text.find((t) => t.startsWith("|16.03.2027"))).toContain("CO");
  });

  it("meal tickets: HR only; the manager exports only their team", async () => {
    const m = await mealTickets(hr(), MONTH);
    expect(m.list.map((x) => x.contractId).sort()).toEqual([ana.contractId, bogdan.contractId].sort());
    expect(m.list.find((x) => x.contractId === ana.contractId)).toMatchObject({ count: 18, value: 40, total: 720 });
    await expect(mealTickets(as(boss), MONTH)).rejects.toBeInstanceOf(AccessError);
    await expect(exportTimesheet(as(boss), MONTH, { format: "meal_tickets" })).rejects.toBeInstanceOf(AccessError);
    const team = await exportTimesheet(as(boss), MONTH, { format: "classic" });
    if ("error" in team) throw new Error(team.error);
    const text: string[] = [];
    (await load(team.bytes)).getWorksheet("Pontaj")!.eachRow((r) => text.push((r.values as unknown[]).join("|")));
    expect(text.join("\n")).not.toContain("Pontaj Cristi");
  });
});

describe("monthly variables", () => {
  const typesOf = async () => Object.fromEntries((await variablesPage(hr(), MONTH)).types.map((t) => [t.key, t.id]));

  it("HR adds and removes amounts; invalid input and contracts of another company are refused", async () => {
    const t = await typesOf();
    expect(await addVariable(hr(), MONTH, { contractId: ana.contractId, variableTypeId: t.bonus, amount: "1.500,50".replace(".", "") })).toEqual({ ok: true });
    expect(await addVariable(hr(), MONTH, { contractId: bogdan.contractId, variableTypeId: t.bonus, amount: "700" })).toEqual({ ok: true });
    expect(await addVariable(hr(), MONTH, { contractId: bogdan.contractId, variableTypeId: t.advance, amount: "300" })).toEqual({ ok: true });
    const neg = await addVariable(hr(), MONTH, { contractId: ana.contractId, variableTypeId: t.bonus, amount: "-5" });
    expect(neg.ok).toBe(false);
    const foreign = await addVariable(hr(), MONTH, { contractId: outsider.contractId, variableTypeId: t.bonus, amount: "5" });
    expect(!foreign.ok && foreign.fieldErrors.contractId).toBeTruthy();
    await expect(addVariable(as(boss), MONTH, { contractId: ana.contractId, variableTypeId: t.bonus, amount: "5" })).rejects.toBeInstanceOf(AccessError);
    const page = await variablesPage(hr(), MONTH);
    expect(page.lines).toHaveLength(3);
    expect(page.totals["Primă"]).toBe(2200.5);
  });

  it("import from the template: all rows or none, matched by marca", async () => {
    const tpl = new ExcelJS.Workbook();
    await tpl.xlsx.load((await variablesTemplate(hr())) as unknown as ArrayBuffer);
    const ws = tpl.getWorksheet("Variabile")!;
    expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual(["CNP", "Marcă", "Nume", "Tip variabilă", "Sumă (lei)", "Observații"]);
    const put = (row: number, values: (string | number)[]) => values.forEach((v, i) => (ws.getCell(row, i + 1).value = v));
    put(2, ["", ana.employeeNo, "Pontaj Ana", "Bonus de performanță", 250, "Proiect"]);
    put(3, ["", "9999", "Nimeni", "Primă", 100, ""]);
    put(4, ["", bogdan.employeeNo, "Pontaj Bogdan", "Tip inexistent", 100, ""]);
    const file = async (wb: ExcelJS.Workbook) => new File([new Uint8Array(await wb.xlsx.writeBuffer())], "variabile.xlsx");
    const bad = await importVariables(hr(), MONTH, await file(tpl));
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.issues.map((i) => i.row)).toEqual([3, 4]);
    expect((await variablesPage(hr(), MONTH)).lines).toHaveLength(3);
    for (const r of [3, 4]) for (let c = 1; c <= 6; c++) ws.getCell(r, c).value = null;
    const good = await importVariables(hr(), MONTH, await file(tpl));
    expect(good).toEqual({ ok: true, added: 1 });
    const export_ = new ExcelJS.Workbook();
    await export_.xlsx.load((await variablesWorkbook(hr(), MONTH)) as unknown as ArrayBuffer);
    expect(export_.getWorksheet("Variabile")!.rowCount).toBe(5);
  });

  it("bonus decision: the bonus types per employee, with the total", async () => {
    const preview = await bonusDecisionPreview(hr(), MONTH);
    expect(preview.list).toEqual([
      { name: "Pontaj Ana", employeeNo: ana.employeeNo, amount: 1750.5 },
      { name: "Pontaj Bogdan", employeeNo: bogdan.employeeNo, amount: 700 },
    ]);
    expect(preview.total).toBe(2450.5);
    const missing = await bonusDecision(hr(), MONTH, { nr_decizie: "", data_decizie: "" });
    expect(missing.ok).toBe(false);
    const res = await bonusDecision(hr(), MONTH, { nr_decizie: "12", data_decizie: "2027-03-31" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.fileName).toBe("Decizie_prima_2027-03_nr_12.docx");
      const xml = (await import("pizzip")).default;
      const doc = new xml(res.bytes).file("word/document.xml")!.asText().replace(/<[^>]+>/g, "");
      expect(doc).toContain("2.450,5");
      expect(doc).toContain("martie");
      expect(doc).toContain("Pontaj Bogdan");
      expect(doc).not.toContain("{{");
    }
    const empty = await bonusDecision(hr(), "2027-04", { nr_decizie: "13", data_decizie: "2027-04-30" });
    expect(empty.ok).toBe(false);
  });

  it("deleting a line of another company does nothing", async () => {
    const [line] = await owner.db.select().from(s.monthlyVariableLine).where(eq(s.monthlyVariableLine.companyId, companyId));
    await deleteVariable(hr(otherCompanyId), line.id);
    expect(await owner.db.select().from(s.monthlyVariableLine).where(eq(s.monthlyVariableLine.id, line.id))).toHaveLength(1);
    await deleteVariable(hr(), line.id);
    expect(await owner.db.select().from(s.monthlyVariableLine).where(eq(s.monthlyVariableLine.id, line.id))).toHaveLength(0);
  });
});

describe("isolation between companies", () => {
  it("HR of another company sees only its own timesheet and cannot write into this one", async () => {
    const other = await getTimesheet(hr(otherCompanyId), MONTH);
    expect(other.rows.map((r) => r.contractId)).toEqual([outsider.contractId]);
    const res = await saveContractMonth(hr(otherCompanyId), MONTH, ana.contractId, { code_10: "NE" });
    expect(res.ok).toBe(false);
    const days = await owner.db.select().from(s.timesheetDay).where(and(eq(s.timesheetDay.contractId, ana.contractId), eq(s.timesheetDay.date, "2027-03-10")));
    expect(days[0].code).toBeNull();
    expect(await getContractMonth(hr(otherCompanyId), MONTH, ana.contractId)).toBeNull();
  });

  it("the database refuses a timesheet day pointing to another company's contract", async () => {
    const [sheet] = await owner.db.select().from(s.timesheet).where(eq(s.timesheet.companyId, otherCompanyId));
    await expect(owner.db.insert(s.timesheetDay).values({ companyId: otherCompanyId, timesheetId: sheet.id, contractId: ana.contractId, date: "2027-03-31" })).rejects.toThrow();
  });
});
