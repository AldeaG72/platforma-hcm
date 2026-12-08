import "server-only";
import ExcelJS from "exceljs";
import { and, asc, eq, gte, inArray, lte, notInArray, or, isNull, sql } from "drizzle-orm";
import { withContext, type Tx } from "@/db/context";
import {
  payrollMonth,
  company,
  contract,
  contractChange,
  department,
  leaveRequest,
  leaveType,
  person,
  suspension,
  termination,
  timesheet,
  timesheetCorrection,
  timesheetDay,
  timesheetSetting,
  workSchedule,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { addDays, formatRo, weekday, weekdayRo, type IsoDate } from "@/lib/dates";
import { fullName } from "@/lib/personnel-labels";
import {
  cellText,
  closedForManagers,
  effectiveDay,
  isCloseDay,
  managerCloseDate,
  generateMonth,
  lastContractDay,
  MANUAL_CODES,
  monthDays,
  monthNameRo,
  monthTotals,
  SUSPENSION_CODES,
  TIMESHEET_CODES,
  valueOn,
  type DayEntry,
  type EffectiveDay,
  type MonthTotals,
  type ShiftDay,
} from "@/lib/timesheet";
import { AccessError, subordinateIds, type LeaveActor } from "./leave";
import { holidayCheckFor, todayIso, type FieldErrors, type Result } from "./personnel";
import { officeToPdf } from "./hr-documents";
import { scheduleDef } from "./schedules";

// Timesheet (SPEC §6.11). RLS keeps every query inside the company; on top of
// that each function checks who acts: HR sees and edits everything, a manager
// only the people below them in the reporting line (never their own row), and
// only while the month is open. After HR validates the month it is locked:
// only HR can correct it, with a reason, and every correction stays in history.

export type TimesheetActor = LeaveActor;

type DayRow = typeof timesheetDay.$inferSelect;
type SheetRow = typeof timesheet.$inferSelect;

export const monthBounds = (month: string) => {
  const days = monthDays(month);
  return { first: days[0], last: days[days.length - 1] };
};

/** Contracts with at least one day in force in the month. */
export async function contractsInMonth(tx: Tx, month: string, ids?: string[]) {
  const { first, last } = monthBounds(month);
  const rows = await tx
    .select({ c: contract, terminationDate: termination.terminationDate })
    .from(contract)
    .leftJoin(termination, eq(termination.contractId, contract.id))
    .where(
      and(
        lte(contract.startDate, last),
        or(isNull(termination.terminationDate), sql`${termination.terminationDate} > ${first}`),
        or(isNull(contract.endDate), sql`${contract.durationType} <> 'fixed'`, gte(contract.endDate, first)),
        ids ? (ids.length ? inArray(contract.id, ids) : sql`false`) : undefined,
      ),
    );
  return rows.map((r) => ({ ...r.c, lastDay: lastContractDay(r.terminationDate, r.c.durationType === "fixed" ? r.c.endDate : null) }));
}

async function ensureSheet(tx: Tx, companyId: string, month: string): Promise<SheetRow> {
  const [existing] = await tx.select().from(timesheet).where(eq(timesheet.month, month));
  if (existing) return existing;
  const [created] = await tx.insert(timesheet).values({ companyId, month }).onConflictDoNothing().returning();
  return created ?? (await tx.select().from(timesheet).where(eq(timesheet.month, month)))[0];
}

/**
 * Regenerates the automatic part of the month for the given contracts (all when
 * omitted): schedule, approved leave, holidays, suspensions, employment dates and
 * the department of each day. What people entered is kept.
 */
async function refreshSheet(tx: Tx, companyId: string, sheet: SheetRow, ids?: string[]) {
  const { first, last } = monthBounds(sheet.month);
  const contracts = await contractsInMonth(tx, sheet.month, ids);
  const cids = contracts.map((c) => c.id);
  if (!ids) {
    // A contract no longer in force this month (e.g. its start date was corrected) leaves the sheet.
    await tx.delete(timesheetDay).where(and(eq(timesheetDay.timesheetId, sheet.id), cids.length ? notInArray(timesheetDay.contractId, cids) : sql`true`));
  }
  if (!cids.length) return;
  const isHoliday = await holidayCheckFor(tx);
  const schedules = new Map((await tx.select().from(workSchedule)).map((s) => [s.id, scheduleDef(s)]));
  const leaves = await tx
    .select({ contractId: leaveRequest.contractId, startDate: leaveRequest.startDate, endDate: leaveRequest.endDate, code: leaveType.code, unit: leaveType.unit })
    .from(leaveRequest)
    .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
    .where(and(inArray(leaveRequest.contractId, cids), eq(leaveRequest.status, "approved"), lte(leaveRequest.startDate, last), gte(leaveRequest.endDate, first)));
  const susps = await tx
    .select()
    .from(suspension)
    .where(and(inArray(suspension.contractId, cids), lte(suspension.startDate, last)));
  const changes = await tx
    .select()
    .from(contractChange)
    .where(and(inArray(contractChange.contractId, cids), inArray(contractChange.field, ["departmentId", "costCenterId"])));
  const existing = await tx
    .select()
    .from(timesheetDay)
    .where(and(eq(timesheetDay.timesheetId, sheet.id), inArray(timesheetDay.contractId, cids)));
  const plans = new Map<string, Map<IsoDate, ShiftDay>>();
  for (const d of existing) {
    if (d.planHours === null) continue;
    if (!plans.has(d.contractId)) plans.set(d.contractId, new Map());
    plans.get(d.contractId)!.set(d.date, { hours: Number(d.planHours), start: d.planStart, end: d.planEnd });
  }

  const values: (typeof timesheetDay.$inferInsert)[] = [];
  for (const c of contracts) {
    const ch = changes.filter((x) => x.contractId === c.id);
    const days = generateMonth({
      month: sheet.month,
      contract: { startDate: c.startDate, lastDay: c.lastDay, hoursPerDay: c.hoursPerDay },
      schedule: c.workScheduleId ? (schedules.get(c.workScheduleId) ?? null) : null,
      isHoliday,
      leaves: leaves.filter((l) => l.contractId === c.id),
      suspensions: susps
        .filter((s) => s.contractId === c.id)
        .map((s) => ({ startDate: s.startDate, endDate: s.resumedOn ? addDays(s.resumedOn, -1) : s.plannedEndDate, code: SUSPENSION_CODES[s.reasonCode] ?? "SUS" })),
      individual: plans.get(c.id),
      orgOn: (date) => ({
        departmentId: valueOn(c.departmentId, ch.filter((x) => x.field === "departmentId"), date),
        costCenterId: valueOn(c.costCenterId, ch.filter((x) => x.field === "costCenterId"), date),
      }),
    });
    for (const d of days) values.push({ companyId, timesheetId: sheet.id, contractId: c.id, ...d });
  }
  for (let i = 0; i < values.length; i += 500) {
    await tx
      .insert(timesheetDay)
      .values(values.slice(i, i + 500))
      .onConflictDoUpdate({
        target: [timesheetDay.contractId, timesheetDay.date],
        set: {
          timesheetId: sql`excluded.timesheet_id`,
          employed: sql`excluded.employed`,
          plannedHours: sql`excluded.planned_hours`,
          autoCode: sql`excluded.auto_code`,
          autoHours: sql`excluded.auto_hours`,
          autoStart: sql`excluded.auto_start`,
          autoEnd: sql`excluded.auto_end`,
          autoNightHours: sql`excluded.auto_night_hours`,
          autoWeekendHolidayHours: sql`excluded.auto_weekend_holiday_hours`,
          departmentId: sql`excluded.department_id`,
          costCenterId: sql`excluded.cost_center_id`,
        },
      });
  }
  await tx.update(timesheet).set({ generatedAt: new Date() }).where(eq(timesheet.id, sheet.id));
}

const num = (v: number | string | null) => (v === null ? null : Number(v));

export function entryOf(d: DayRow): DayEntry {
  return {
    code: d.code,
    workedHours: num(d.workedHours),
    startTime: d.startTime,
    endTime: d.endTime,
    nightHours: num(d.nightHours),
    weekendHolidayHours: num(d.weekendHolidayHours),
    overtimeHours: num(d.overtimeHours),
    overtimeMode: d.overtimeMode,
  };
}

export function effectiveOf(d: DayRow): EffectiveDay {
  return effectiveDay(
    {
      date: d.date,
      employed: d.employed,
      plannedHours: Number(d.plannedHours),
      autoCode: d.autoCode,
      autoHours: Number(d.autoHours),
      autoStart: d.autoStart,
      autoEnd: d.autoEnd,
      autoNightHours: Number(d.autoNightHours),
      autoWeekendHolidayHours: Number(d.autoWeekendHolidayHours),
      departmentId: d.departmentId,
      costCenterId: d.costCenterId,
    },
    entryOf(d),
  );
}

/** Which contracts the actor may see: all for HR, the people below them for a manager. */
async function visibleContractIds(tx: Tx, actor: TimesheetActor, month: string): Promise<string[] | undefined> {
  if (actor.isHr) return undefined;
  if (!actor.personId) throw new AccessError();
  const subs = await subordinateIds(tx, actor.personId);
  subs.delete(actor.personId);
  if (!subs.size) throw new AccessError();
  const rows = await contractsInMonth(tx, month);
  return rows.filter((c) => subs.has(c.personId)).map((c) => c.id);
}

export type TimesheetRow = {
  contractId: string;
  personId: string;
  name: string;
  employeeNo: string;
  jobTitle: string;
  departmentName: string | null;
  cnp: string | null;
  scheduleKind: "fixed" | "shifts" | "individual";
  mealTicketValue: number | null;
  days: EffectiveDay[];
  totals: MonthTotals;
  warnings: string[];
};

async function loadRows(tx: Tx, sheet: SheetRow, ids?: string[], filter: { departmentId?: string; contractId?: string } = {}): Promise<TimesheetRow[]> {
  const days = await tx
    .select()
    .from(timesheetDay)
    .where(and(eq(timesheetDay.timesheetId, sheet.id), ids ? (ids.length ? inArray(timesheetDay.contractId, ids) : sql`false`) : undefined))
    .orderBy(asc(timesheetDay.date));
  const cids = [...new Set(days.map((d) => d.contractId))];
  if (!cids.length) return [];
  const contracts = await tx
    .select({ c: contract, p: person, dept: department.name, kind: workSchedule.kind })
    .from(contract)
    .innerJoin(person, eq(person.id, contract.personId))
    .leftJoin(department, eq(department.id, contract.departmentId))
    .leftJoin(workSchedule, eq(workSchedule.id, contract.workScheduleId))
    .where(inArray(contract.id, cids));
  const deptNames = new Map((await tx.select({ id: department.id, name: department.name }).from(department)).map((d) => [d.id, d.name]));
  const rows: TimesheetRow[] = [];
  for (const r of contracts) {
    const own = days.filter((d) => d.contractId === r.c.id);
    if (filter.contractId && r.c.id !== filter.contractId) continue;
    if (filter.departmentId && !own.some((d) => d.employed && d.departmentId === filter.departmentId)) continue;
    const eff = own.map(effectiveOf);
    const mealValue = r.c.mealTicketValue === null ? null : Number(r.c.mealTicketValue);
    const warnings: string[] = [];
    const kind = r.kind ?? "fixed";
    if (kind === "individual" && !own.some((d) => d.planHours !== null && Number(d.planHours) > 0)) warnings.push("Programul individual al lunii nu este completat.");
    if (!r.c.workScheduleId) warnings.push("Contractul nu are program de lucru; pontajul este calculat implicit luni–vineri.");
    // The department shown is the one of the last day in force in the month.
    const lastDept = [...own].reverse().find((d) => d.employed)?.departmentId ?? r.c.departmentId;
    rows.push({
      contractId: r.c.id,
      personId: r.p.id,
      name: fullName(r.p),
      employeeNo: r.c.employeeNo,
      jobTitle: r.c.jobTitle,
      departmentName: lastDept ? (deptNames.get(lastDept) ?? r.dept) : r.dept,
      cnp: r.p.cnp,
      scheduleKind: kind,
      mealTicketValue: mealValue,
      days: eff,
      totals: monthTotals(eff, mealValue),
      warnings,
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, "ro") || a.employeeNo.localeCompare(b.employeeNo));
}

/**
 * The month's timesheet as the actor may see it. An open month is regenerated
 * first, so it always reflects the latest approved leave and contract data.
 */
export async function getTimesheet(actor: TimesheetActor, month: string, filter: { departmentId?: string; contractId?: string } = {}, today: IsoDate = todayIso()) {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const ids = await visibleContractIds(tx, actor, month);
    let sheet = await ensureSheet(tx, actor.companyId, month);
    if (sheet.status === "open") {
      await refreshSheet(tx, actor.companyId, sheet, ids);
      sheet = (await tx.select().from(timesheet).where(eq(timesheet.id, sheet.id)))[0];
    }
    const rows = await loadRows(tx, sheet, ids, filter);
    const closeDay = await managerCloseDayOf(tx);
    const managerClose = closeDay ? { date: managerCloseDate(month, closeDay), closed: closedForManagers(month, closeDay, today) } : null;
    return { sheet, rows, days: monthDays(month), managerClose };
  });
}

export type DayDetail = { row: DayRow; effective: EffectiveDay };

/** One contract's month, with the raw entries (for the edit form) and its history. */
export async function getContractMonth(actor: TimesheetActor, month: string, contractId: string, today: IsoDate = todayIso()) {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const ids = await visibleContractIds(tx, actor, month);
    if (ids && !ids.includes(contractId)) throw new AccessError();
    let sheet = await ensureSheet(tx, actor.companyId, month);
    if (sheet.status === "open") {
      await refreshSheet(tx, actor.companyId, sheet, [contractId]);
      sheet = (await tx.select().from(timesheet).where(eq(timesheet.id, sheet.id)))[0];
    }
    const [row] = await loadRows(tx, sheet, [contractId]);
    if (!row) return null;
    const raw = await tx
      .select()
      .from(timesheetDay)
      .where(and(eq(timesheetDay.timesheetId, sheet.id), eq(timesheetDay.contractId, contractId)))
      .orderBy(asc(timesheetDay.date));
    const history = await tx
      .select()
      .from(timesheetCorrection)
      .where(and(eq(timesheetCorrection.timesheetId, sheet.id), eq(timesheetCorrection.contractId, contractId)))
      .orderBy(asc(timesheetCorrection.createdAt));
    const canEdit = actor.isHr || (sheet.status === "open" && !closedForManagers(month, await managerCloseDayOf(tx), today));
    return { sheet, row, raw: raw.map((r) => ({ row: r, effective: effectiveOf(r) })), history, canEdit, fields: editableFields(actor) };
  });
}

// ------------------------------------------------------------------ entries

/** Day fields, as named in the month form (`<field>_<day>`). */
export const DAY_FIELDS = ["code", "hours", "start", "end", "night", "wh", "ot", "otm", "plan", "pstart", "pend", "note"] as const;
export type DayField = (typeof DAY_FIELDS)[number];

/** The manager enters overtime, night and weekend/holiday hours, unexcused absences and individual schedules; HR everything. */
export function editableFields(actor: TimesheetActor): DayField[] {
  return actor.isHr ? [...DAY_FIELDS] : ["code", "night", "wh", "ot", "otm", "plan", "pstart", "pend", "note"];
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

type ParsedDay = {
  code: string | null;
  workedHours: number | null;
  startTime: string | null;
  endTime: string | null;
  nightHours: number | null;
  weekendHolidayHours: number | null;
  overtimeHours: number;
  overtimeMode: "paid" | "time_off" | null;
  planHours: number | null;
  planStart: string | null;
  planEnd: string | null;
  note: string | null;
};

const COLUMN_OF: Record<DayField, keyof ParsedDay> = {
  code: "code",
  hours: "workedHours",
  start: "startTime",
  end: "endTime",
  night: "nightHours",
  wh: "weekendHolidayHours",
  ot: "overtimeHours",
  otm: "overtimeMode",
  plan: "planHours",
  pstart: "planStart",
  pend: "planEnd",
  note: "note",
};

const FIELD_LABELS: Record<keyof ParsedDay, string> = {
  code: "Cod",
  workedHours: "Ore lucrate",
  startTime: "Ora de intrare",
  endTime: "Ora de ieșire",
  nightHours: "Ore de noapte",
  weekendHolidayHours: "Ore weekend/sărbători",
  overtimeHours: "Ore suplimentare",
  overtimeMode: "Ore suplimentare: mod",
  planHours: "Program individual: ore",
  planStart: "Program individual: început",
  planEnd: "Program individual: sfârșit",
  note: "Observație",
};
export const TIMESHEET_FIELD_LABELS = FIELD_LABELS;

function parseDayInput(raw: Record<string, unknown>, day: number, fields: DayField[], current: DayRow, errors: FieldErrors): ParsedDay {
  const get = (f: DayField) => (fields.includes(f) && raw[`${f}_${day}`] !== undefined ? String(raw[`${f}_${day}`]).trim() : undefined);
  const out: ParsedDay = {
    code: current.code,
    workedHours: num(current.workedHours),
    startTime: current.startTime,
    endTime: current.endTime,
    nightHours: num(current.nightHours),
    weekendHolidayHours: num(current.weekendHolidayHours),
    overtimeHours: Number(current.overtimeHours),
    overtimeMode: current.overtimeMode,
    planHours: num(current.planHours),
    planStart: current.planStart,
    planEnd: current.planEnd,
    note: current.note,
  };
  const err = (f: DayField, m: string) => (errors[`${f}_${day}`] ??= []).push(m);
  const hoursOf = (f: DayField, v: string) => {
    const n = Number(v.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 24) {
      err(f, "Între 0 și 24.");
      return null;
    }
    return Math.round(n * 100) / 100;
  };
  const code = get("code");
  if (code !== undefined) {
    if (code === "auto") out.code = null;
    else if (code === "worked") out.code = "";
    else if ((MANUAL_CODES as readonly string[]).includes(code)) out.code = code;
    else err("code", "Cod necunoscut.");
  }
  for (const f of ["hours", "night", "wh", "plan"] as const) {
    const v = get(f);
    if (v === undefined) continue;
    (out[COLUMN_OF[f]] as number | null) = v === "" ? null : hoursOf(f, v);
  }
  const ot = get("ot");
  if (ot !== undefined) out.overtimeHours = ot === "" ? 0 : (hoursOf("ot", ot) ?? 0);
  const otm = get("otm");
  if (otm !== undefined) out.overtimeMode = otm === "time_off" ? "time_off" : otm === "paid" ? "paid" : null;
  if (out.overtimeHours > 0 && !out.overtimeMode) out.overtimeMode = "paid";
  if (!(out.overtimeHours > 0)) out.overtimeMode = null;
  for (const f of ["start", "end", "pstart", "pend"] as const) {
    const v = get(f);
    if (v === undefined) continue;
    if (v && !TIME_RE.test(v)) err(f, "Ora în formatul HH:MM.");
    else (out[COLUMN_OF[f]] as string | null) = v || null;
  }
  const note = get("note");
  if (note !== undefined) out.note = note.slice(0, 300) || null;
  return out;
}

/**
 * Saves the entries of one contract's month (only the days that changed).
 * A manager may do so for the people below them while the month is open; HR
 * always, but a validated month needs a reason and is logged as a correction.
 */
export async function saveContractMonth(actor: TimesheetActor, month: string, contractId: string, raw: Record<string, unknown>, today: IsoDate = todayIso()): Promise<Result<{ changed: number }>> {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const ids = await visibleContractIds(tx, actor, month);
    if (ids && !ids.includes(contractId)) throw new AccessError();
    const sheet = await ensureSheet(tx, actor.companyId, month);
    const locked = sheet.status === "validated";
    if (locked && !actor.isHr) return { ok: false, fieldErrors: {}, message: "Pontajul lunii a fost validat de HR și nu mai poate fi modificat." };
    if (!actor.isHr) {
      const closeDay = await managerCloseDayOf(tx);
      if (closedForManagers(month, closeDay, today))
        return { ok: false, fieldErrors: {}, message: `Pontajul lunii s-a închis pentru manageri pe ${formatRo(managerCloseDate(month, closeDay!))}. Pentru corecturi, contactați HR.` };
    }
    const reason = String(raw.reason ?? "").trim();
    if (locked && !reason) return { ok: false, fieldErrors: { reason: ["Motivul corecturii este obligatoriu după validare."] } };
    const fields = editableFields(actor);
    const current = await tx
      .select()
      .from(timesheetDay)
      .where(and(eq(timesheetDay.timesheetId, sheet.id), eq(timesheetDay.contractId, contractId)));
    if (!current.length) return { ok: false, fieldErrors: {}, message: "Contractul nu apare în pontajul acestei luni." };
    const errors: FieldErrors = {};
    const updates: { row: DayRow; next: ParsedDay; changes: Record<string, { old: unknown; new: unknown }> }[] = [];
    for (const row of current) {
      const dayNo = Number(row.date.slice(8, 10));
      const next = parseDayInput(raw, dayNo, fields, row, errors);
      // A manager records unexcused absences only (leave and other codes come from approved requests).
      if (!actor.isHr && next.code !== row.code && next.code !== null && next.code !== "NE") (errors[`code_${dayNo}`] ??= []).push("Managerul poate marca doar absența nemotivată.");
      const before: ParsedDay = {
        code: row.code,
        workedHours: num(row.workedHours),
        startTime: row.startTime,
        endTime: row.endTime,
        nightHours: num(row.nightHours),
        weekendHolidayHours: num(row.weekendHolidayHours),
        overtimeHours: Number(row.overtimeHours),
        overtimeMode: row.overtimeMode,
        planHours: num(row.planHours),
        planStart: row.planStart,
        planEnd: row.planEnd,
        note: row.note,
      };
      const changes: Record<string, { old: unknown; new: unknown }> = {};
      for (const k of Object.keys(before) as (keyof ParsedDay)[]) if (before[k] !== next[k]) changes[k] = { old: before[k], new: next[k] };
      if (Object.keys(changes).length) updates.push({ row, next, changes });
    }
    if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
    if (!updates.length) return { ok: true, changed: 0 };
    let planChanged = false;
    for (const u of updates) {
      await tx
        .update(timesheetDay)
        .set({ ...u.next, updatedByName: actor.audit.name, updatedAt: new Date() })
        .where(eq(timesheetDay.id, u.row.id));
      await tx.insert(timesheetCorrection).values({
        companyId: actor.companyId,
        timesheetId: sheet.id,
        contractId,
        date: u.row.date,
        changes: u.changes,
        reason: reason || null,
        afterValidation: locked,
        byName: actor.audit.name,
        byRole: actor.isHr ? "hr" : "manager",
      });
      if ("planHours" in u.changes || "planStart" in u.changes || "planEnd" in u.changes) planChanged = true;
    }
    // A new individual schedule changes the generated part of this contract's month.
    if (planChanged) await refreshSheet(tx, actor.companyId, sheet, [contractId]);
    if (locked) {
      const [c] = await tx.select({ employeeNo: contract.employeeNo }).from(contract).where(eq(contract.id, contractId));
      await recordAudit(tx, actor.audit, {
        companyId: actor.companyId,
        action: "timesheet.corrected",
        entityType: "timesheet",
        entityId: sheet.id,
        summary: `Pontaj ${monthNameRo(month)}, marca ${c?.employeeNo ?? ""}: ${updates.length} ${updates.length === 1 ? "zi corectată" : "zile corectate"} – ${reason}`,
      });
    }
    return { ok: true, changed: updates.length };
  });
}

/**
 * HR validates the month: it is locked for managers and the generated part stops
 * following later changes. Returns the open warnings first unless `confirm` is set.
 */
export async function validateTimesheet(actor: TimesheetActor, month: string, confirm: boolean): Promise<{ ok: true } | { ok: false; message: string; warnings?: string[] }> {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const sheet = await ensureSheet(tx, actor.companyId, month);
    if (sheet.status === "validated") return { ok: false, message: "Pontajul lunii este deja validat." };
    await refreshSheet(tx, actor.companyId, sheet);
    const rows = await loadRows(tx, sheet);
    const warnings = rows.flatMap((r) => r.warnings.map((w) => `${r.name} (marca ${r.employeeNo}): ${w}`));
    if (warnings.length && !confirm) return { ok: false, message: "Verificați înainte de validare:", warnings };
    await tx.update(timesheet).set({ status: "validated", validatedAt: new Date(), validatedByName: actor.audit.name }).where(eq(timesheet.id, sheet.id));
    // The payroll month starts here (SPEC §6.14: "pontaj validat de HR").
    await tx.insert(payrollMonth).values({ companyId: actor.companyId, month }).onConflictDoNothing();
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "timesheet.validated",
      entityType: "timesheet",
      entityId: sheet.id,
      summary: `Pontaj ${monthNameRo(month)} validat (${rows.length} contracte)`,
    });
    return { ok: true };
  });
}

// ------------------------------------------------------------------ settings

async function managerCloseDayOf(tx: Tx): Promise<number | null> {
  const [row] = await tx.select({ day: timesheetSetting.managerCloseDay }).from(timesheetSetting);
  return row?.day ?? null;
}

/** The company's timesheet rules (HR). */
export async function getTimesheetSetting(actor: TimesheetActor) {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [row] = await tx.select().from(timesheetSetting);
    return { managerCloseDay: row?.managerCloseDay ?? null, updatedByName: row?.updatedByName ?? null, updatedAt: row?.updatedAt ?? null };
  });
}

/** Sets or clears the day a month closes for managers (HR, logged). */
export async function saveTimesheetSetting(actor: TimesheetActor, raw: { managerCloseDay?: unknown }): Promise<Result<object>> {
  if (!actor.isHr) throw new AccessError();
  const text = String(raw.managerCloseDay ?? "").trim();
  const day = text ? Number(text) : null;
  if (day !== null && !isCloseDay(day)) return { ok: false, fieldErrors: { managerCloseDay: ["Alegeți o zi între 1 și 28, sau lăsați gol."] } };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [before] = await tx.select().from(timesheetSetting);
    if ((before?.managerCloseDay ?? null) === day) return { ok: true };
    await tx
      .insert(timesheetSetting)
      .values({ companyId: actor.companyId, managerCloseDay: day, updatedByName: actor.audit.name })
      .onConflictDoUpdate({ target: timesheetSetting.companyId, set: { managerCloseDay: day, updatedByName: actor.audit.name, updatedAt: new Date() } });
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "timesheet.settings_updated",
      entityType: "timesheet_setting",
      entityId: actor.companyId,
      summary: day ? `Închidere automată a pontajului pentru manageri: ziua ${day} a lunii următoare` : "Închiderea automată a pontajului pentru manageri a fost oprită",
      changes: { managerCloseDay: { old: before?.managerCloseDay ?? null, new: day } },
    });
    return { ok: true };
  });
}

/** Months that have a timesheet, newest first, with their status. */
export async function timesheetMonths(actor: TimesheetActor) {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, (tx) => tx.select().from(timesheet).orderBy(sql`${timesheet.month} desc`));
}

/** Corrections made after validation in a month (shown to HR on the timesheet page). */
export async function lateCorrections(actor: TimesheetActor, month: string) {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [sheet] = await tx.select().from(timesheet).where(eq(timesheet.month, month));
    if (!sheet) return [];
    return tx
      .select({ id: timesheetCorrection.id, date: timesheetCorrection.date, reason: timesheetCorrection.reason, byName: timesheetCorrection.byName, createdAt: timesheetCorrection.createdAt, changes: timesheetCorrection.changes, contractId: contract.id, employeeNo: contract.employeeNo, lastName: person.lastName, firstName: person.firstName })
      .from(timesheetCorrection)
      .innerJoin(contract, eq(contract.id, timesheetCorrection.contractId))
      .innerJoin(person, eq(person.id, contract.personId))
      .where(and(eq(timesheetCorrection.timesheetId, sheet.id), eq(timesheetCorrection.afterValidation, true)))
      .orderBy(asc(timesheetCorrection.createdAt));
  });
}

export async function departmentsOf(actor: TimesheetActor) {
  return withContext({ companyId: actor.companyId }, (tx) => tx.select({ id: department.id, name: department.name }).from(department).orderBy(asc(department.name)));
}

// ------------------------------------------------------------------ exports

export type ExportFormat = "classic" | "attendance" | "meal_tickets";

const thin = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const greyFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFEDEDED" } };
const n = (v: number) => (v ? v : "");

function codesUsed(rows: TimesheetRow[]): string[] {
  const set = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r.totals.codes)) set.add(k);
  const order = Object.keys(TIMESHEET_CODES);
  return [...set].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
}

function header(ws: ExcelJS.Worksheet, title: string, companyName: string, sheet: SheetRow, width: number) {
  ws.addRow([companyName]).font = { bold: true };
  ws.addRow([`${title} – ${monthNameRo(sheet.month)}`]).font = { bold: true, size: 13 };
  ws.addRow([sheet.status === "validated" ? `Validat de HR${sheet.validatedByName ? ` (${sheet.validatedByName})` : ""}${sheet.validatedAt ? ` la ${formatRo(sheet.validatedAt.toISOString().slice(0, 10))}` : ""}` : "Nevalidat – document de lucru"]);
  ws.addRow([]);
  for (let i = 1; i <= 3; i++) ws.mergeCells(i, 1, i, Math.max(2, width));
}

function classicSheet(wb: ExcelJS.Workbook, rows: TimesheetRow[], days: IsoDate[], sheet: SheetRow, companyName: string, isHoliday: (d: IsoDate) => boolean) {
  const ws = wb.addWorksheet("Pontaj", { pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  const codes = codesUsed(rows);
  const totalsHeads = ["Ore lucrate", "Zile lucrate", ...codes, "Ore supl. plătite", "Ore supl. compensate", "Ore noapte", "Ore weekend / SL", "Tichete"];
  const heads = ["Marca", "Nume", "Departament", ...days.map((d) => d.slice(8, 10)), ...totalsHeads];
  header(ws, "Pontaj", companyName, sheet, heads.length);
  const h = ws.addRow(heads);
  h.font = { bold: true };
  h.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  const wd = ws.addRow(["", "", "", ...days.map((d) => weekdayRo(d).slice(0, 2)), ...totalsHeads.map(() => "")]);
  wd.alignment = { horizontal: "center" };
  for (const r of rows) {
    const t = r.totals;
    ws.addRow([
      r.employeeNo,
      r.name,
      r.departmentName ?? "",
      ...r.days.map((d) => cellText(d)),
      t.workedHours,
      t.workedDays,
      ...codes.map((c) => n(t.codes[c] ?? 0)),
      n(t.overtimePaid),
      n(t.overtimeTimeOff),
      n(t.night),
      n(t.weekendHoliday),
      n(t.mealTickets),
    ]);
  }
  const first = 5;
  ws.eachRow((row, i) => {
    if (i < first) return;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      if (col > heads.length) return;
      cell.border = border;
      const di = col - 4;
      if (di >= 0 && di < days.length) {
        cell.alignment = { horizontal: "center" };
        const d = days[di];
        if (weekday(d) === 0 || weekday(d) === 6 || isHoliday(d)) cell.fill = greyFill;
      }
    });
  });
  ws.getColumn(1).width = 8;
  ws.getColumn(2).width = 26;
  ws.getColumn(3).width = 16;
  for (let i = 0; i < days.length; i++) ws.getColumn(4 + i).width = 4.5;
  for (let i = 0; i < totalsHeads.length; i++) ws.getColumn(4 + days.length + i).width = 9;
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: first + 1 }];
  ws.addRow([]);
  ws.addRow([`Legendă: ${Object.entries(TIMESHEET_CODES).filter(([k]) => codes.includes(k)).map(([k, v]) => `${k} – ${v}`).join("; ") || "—"}. Cifrele sunt ore lucrate; „+” = ore suplimentare.`]);
}

function attendanceSheet(wb: ExcelJS.Workbook, r: TimesheetRow, sheet: SheetRow, companyName: string, withSignature: boolean, used: Set<string>) {
  let name = `${r.employeeNo} ${r.name}`.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
  while (used.has(name)) name = name.slice(0, 28) + Math.floor(Math.random() * 100);
  used.add(name);
  const ws = wb.addWorksheet(name, { pageSetup: { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  const heads = ["Data", "Ziua", "Ora intrare", "Ora ieșire", "Ore", "Cod", ...(withSignature ? ["Semnătura"] : [])];
  header(ws, "Condică de prezență", companyName, sheet, heads.length);
  ws.addRow([`${r.name} – marca ${r.employeeNo}${r.jobTitle ? `, ${r.jobTitle}` : ""}${r.departmentName ? `, ${r.departmentName}` : ""}`]).font = { bold: true };
  ws.addRow([]);
  const h = ws.addRow(heads);
  h.font = { bold: true };
  for (const d of r.days) {
    if (!d.employed) continue;
    const row = ws.addRow([formatRo(d.date), weekdayRo(d.date), d.start ?? "", d.end ?? "", d.hours ? d.hours + d.overtime : "", d.code ?? "", ...(withSignature ? [""] : [])]);
    row.eachCell({ includeEmpty: true }, (c, col) => {
      if (col <= heads.length) c.border = border;
    });
    if (weekday(d.date) === 0 || weekday(d.date) === 6) row.eachCell({ includeEmpty: true }, (c, col) => col <= heads.length && (c.fill = greyFill));
  }
  ws.addRow([]);
  ws.addRow(["Total ore lucrate", "", "", "", r.totals.workedHours + r.totals.overtimePaid + r.totals.overtimeTimeOff]).font = { bold: true };
  [12, 11, 11, 11, 7, 7, 22].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

function mealSheet(wb: ExcelJS.Workbook, rows: TimesheetRow[], sheet: SheetRow, companyName: string) {
  const ws = wb.addWorksheet("Tichete de masă");
  const heads = ["Marca", "CNP", "Nume", "Zile lucrate", "Număr tichete", "Valoare nominală (lei)", "Valoare totală (lei)"];
  header(ws, "Tichete de masă", companyName, sheet, heads.length);
  ws.addRow(heads).font = { bold: true };
  let count = 0;
  let total = 0;
  for (const r of rows) {
    if (!r.mealTicketValue) continue;
    ws.addRow([r.employeeNo, r.cnp ?? "", r.name, r.totals.workedDays, r.totals.mealTickets, r.mealTicketValue, r.totals.mealTicketsValue]);
    count += r.totals.mealTickets;
    total += r.totals.mealTicketsValue;
  }
  ws.addRow(["Total", "", "", "", count, "", Math.round(total * 100) / 100]).font = { bold: true };
  [8, 15, 28, 12, 14, 20, 18].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

/** Excel (or PDF through LibreOffice) of the month: classic grid, attendance sheet or meal tickets. */
export async function exportTimesheet(
  actor: TimesheetActor,
  month: string,
  opts: { format: ExportFormat; pdf?: boolean; departmentId?: string; contractId?: string; signature?: boolean },
): Promise<{ bytes: Buffer; fileName: string; mime: string } | { error: string }> {
  if (opts.format === "meal_tickets" && !actor.isHr) throw new AccessError();
  const { sheet, rows, days } = await getTimesheet(actor, month, { departmentId: opts.departmentId, contractId: opts.contractId });
  if (!rows.length) return { error: "Nu există angajați în selecția aleasă." };
  const { companyName, isHoliday } = await withContext({ companyId: actor.companyId }, async (tx) => ({
    companyName: (await tx.select({ name: company.name }).from(company).where(eq(company.id, actor.companyId)))[0]?.name ?? "",
    isHoliday: await holidayCheckFor(tx),
  }));
  const wb = new ExcelJS.Workbook();
  wb.creator = "Platforma HCM";
  if (opts.format === "classic") classicSheet(wb, rows, days, sheet, companyName, isHoliday);
  else if (opts.format === "attendance") {
    const used = new Set<string>();
    for (const r of rows) attendanceSheet(wb, r, sheet, companyName, opts.signature !== false, used);
  } else mealSheet(wb, rows, sheet, companyName);
  const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
  const base = `${opts.format === "classic" ? "Pontaj" : opts.format === "attendance" ? "Condica" : "Tichete"}_${month}${opts.contractId && rows[0] ? `_${rows[0].employeeNo}` : ""}`;
  await withContext({ companyId: actor.companyId }, (tx) =>
    recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "timesheet.exported", entityType: "timesheet", entityId: sheet.id, summary: `${base}${opts.pdf ? ".pdf" : ".xlsx"} (${rows.length} contracte)` }),
  );
  if (opts.pdf) {
    const pdf = await officeToPdf(xlsx, "xlsx");
    if (!pdf) return { error: "Conversia în PDF nu este disponibilă pe acest server (lipsește LibreOffice). Descărcați varianta Excel." };
    return { bytes: pdf, fileName: `${base}.pdf`, mime: "application/pdf" };
  }
  return { bytes: xlsx, fileName: `${base}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
}

/** Meal tickets of the month per contract (for the timesheet page and the payroll package). */
export async function mealTickets(actor: TimesheetActor, month: string) {
  if (!actor.isHr) throw new AccessError();
  const { rows, sheet } = await getTimesheet(actor, month);
  const list = rows
    .filter((r) => r.mealTicketValue)
    .map((r) => ({ contractId: r.contractId, name: r.name, employeeNo: r.employeeNo, workedDays: r.totals.workedDays, count: r.totals.mealTickets, value: r.mealTicketValue!, total: r.totals.mealTicketsValue }));
  return { sheet, list, count: list.reduce((s, r) => s + r.count, 0), total: Math.round(list.reduce((s, r) => s + r.total, 0) * 100) / 100 };
}

/** Status of a month's timesheet without regenerating it (dashboard). */
export async function timesheetStatus(actor: TimesheetActor, month: string): Promise<"open" | "validated" | "none"> {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => (await tx.select({ status: timesheet.status }).from(timesheet).where(eq(timesheet.month, month)))[0]?.status ?? "none");
}
