// Leave rules (SPEC §6.10) as pure functions, so they can be unit-tested:
// leave types, counting days, annual-leave accrual, carry-over, balances,
// who approves, partial cancellation and medical-certificate deadlines.
import { addDays, parseIso, type IsoDate } from "./dates";
import { addMonths, countWorkingDays, type HolidayCheck } from "./working-days";

export type LeaveKind = "annual" | "none" | "event";
export type LeaveUnit = "working" | "calendar";
export type Rounding = "nearest" | "down" | "up";

export type LeaveTypeDefault = {
  key: string;
  code: string;
  name: string;
  kind: LeaveKind;
  eventDays?: number;
  unit: LeaveUnit;
  documentRequired: boolean;
  documentLabel?: string;
  paid: boolean;
  templateCode?: string;
  /** Asks for the relation (death of a relative). */
  relation?: "death_1" | "death_2" | "child";
};

/** The leave types of SPEC §6.10, with the default days per event (adjustable per company). */
export const DEFAULT_LEAVE_TYPES: LeaveTypeDefault[] = [
  { key: "co", code: "CO", name: "Concediu de odihnă", kind: "annual", unit: "working", documentRequired: false, paid: true, templateCode: "leave_request" },
  { key: "cfp", code: "CFP", name: "Concediu fără plată", kind: "none", unit: "working", documentRequired: false, paid: false },
  { key: "cm", code: "CM", name: "Concediu medical", kind: "none", unit: "calendar", documentRequired: true, documentLabel: "Certificatul medical", paid: true },
  { key: "paternal", code: "CP", name: "Concediu paternal", kind: "event", eventDays: 10, unit: "working", documentRequired: true, documentLabel: "Certificatul de naștere", paid: true, templateCode: "leave_paternal", relation: "child" },
  { key: "childcare_course", code: "CP", name: "Curs de puericultură (peste concediul paternal)", kind: "event", eventDays: 5, unit: "working", documentRequired: true, documentLabel: "Adeverința de absolvire a cursului", paid: true },
  { key: "marriage_own", code: "EF", name: "Căsătoria salariatului", kind: "event", eventDays: 5, unit: "working", documentRequired: true, documentLabel: "Certificatul de căsătorie", paid: true, templateCode: "leave_marriage_own" },
  { key: "marriage_child", code: "EF", name: "Căsătoria unui copil", kind: "event", eventDays: 2, unit: "working", documentRequired: true, documentLabel: "Certificatul de căsătorie", paid: true, templateCode: "leave_marriage_child", relation: "child" },
  { key: "death_1", code: "EF", name: "Decesul unei rude de gradul I", kind: "event", eventDays: 3, unit: "working", documentRequired: true, documentLabel: "Certificatul de deces", paid: true, templateCode: "leave_death", relation: "death_1" },
  { key: "death_2", code: "EF", name: "Decesul unei rude de gradul II", kind: "event", eventDays: 1, unit: "working", documentRequired: true, documentLabel: "Certificatul de deces", paid: true, templateCode: "leave_death", relation: "death_2" },
  { key: "blood", code: "DS", name: "Donare de sânge", kind: "event", eventDays: 1, unit: "working", documentRequired: true, documentLabel: "Adeverința de donare", paid: true, templateCode: "leave_blood" },
  { key: "study", code: "CS", name: "Concediu pentru studii (fără plată)", kind: "none", unit: "working", documentRequired: false, paid: false },
];

export const defaultLeaveType = (key: string) => DEFAULT_LEAVE_TYPES.find((t) => t.key === key);

/** Relatives for the death leave (SPEC §14.7 – list to be confirmed by the product owner). */
export const RELATIONS: Record<"death_1" | "death_2" | "child", string[]> = {
  death_1: ["Soț / soție", "Copil", "Mamă", "Tată", "Socru", "Soacră"],
  death_2: ["Bunic / bunică", "Frate", "Soră", "Nepot / nepoată (de la copil)"],
  child: ["Fiu", "Fiică"],
};

// ---------------------------------------------------------------- counting days

/** Days a leave takes: working days (no weekends, no legal or company holidays) or calendar days. */
/** Whether a date is a working day of the employee (after their schedule); without one, Monday–Friday without holidays. */
export type WorkDayCheck = (date: IsoDate) => boolean;

export function countLeaveDays(from: IsoDate, to: IsoDate, unit: LeaveUnit, isHoliday: HolidayCheck, workDay?: WorkDayCheck): number {
  if (to < from) return 0;
  if (unit === "calendar") return Math.round((parseIso(to).getTime() - parseIso(from).getTime()) / 86_400_000) + 1;
  if (!workDay) return countWorkingDays(from, to, isHoliday);
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (workDay(d)) n++;
  return n;
}

const lastDayOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const maxDate = (a: IsoDate, b: IsoDate) => (a > b ? a : b);
const minDate = (a: IsoDate, b: IsoDate) => (a < b ? a : b);

export function roundDays(value: number, rule: Rounding): number {
  const v = Math.round(value * 1e6) / 1e6; // avoid 9.9999999 from fractions
  if (rule === "down") return Math.floor(v);
  if (rule === "up") return Math.ceil(v);
  return Math.round(v);
}

// ---------------------------------------------------------------- annual leave

export type Employment = { annualDays: number; startDate: IsoDate; endDate?: IsoDate | null };

/**
 * Annual leave earned in `year` up to and including the month of `asOf`
 * (SPEC §6.10: accrued monthly, pro rata). Each month brings annual/12, reduced
 * in proportion to the days of that month the contract was in force (hiring or
 * termination mid-month). The current month counts in full (de confirmat).
 * Without `asOf`: the right for the whole year.
 */
export function accruedLeave(e: Employment, year: number, rounding: Rounding, asOf?: IsoDate): number {
  const lastMonth = asOf ? (Number(asOf.slice(0, 4)) < year ? 0 : Number(asOf.slice(0, 4)) > year ? 12 : Number(asOf.slice(5, 7))) : 12;
  let total = 0;
  for (let m = 1; m <= lastMonth; m++) {
    const first = iso(year, m, 1);
    const last = iso(year, m, lastDayOfMonth(year, m));
    const from = maxDate(first, e.startDate);
    const to = e.endDate ? minDate(last, e.endDate) : last;
    if (to < from) continue;
    const days = countLeaveDays(from, to, "calendar", () => false);
    total += (e.annualDays / 12) * (days / lastDayOfMonth(year, m));
  }
  return roundDays(total, rounding);
}

/**
 * Last day the days carried over into `year` (earned in year − 1) can be used:
 * `months` after the end of the year they were earned in (Codul muncii art. 146;
 * default 18 → 30 June of year + 1).
 */
export function carryoverExpiry(year: number, months: number): IsoDate {
  return addDays(addMonths(iso(year, 1, 1), months), -1);
}

export type TakenRange = { startDate: IsoDate; endDate: IsoDate };

/** Days of the ranges that fall inside [from, to]. */
export function daysWithin(ranges: TakenRange[], from: IsoDate, to: IsoDate, unit: LeaveUnit, isHoliday: HolidayCheck, workDay?: WorkDayCheck): number {
  let n = 0;
  for (const r of ranges) {
    const a = maxDate(r.startDate, from);
    const b = minDate(r.endDate, to);
    if (b >= a) n += countLeaveDays(a, b, unit, isHoliday, workDay);
  }
  return n;
}

export type AnnualBalance = {
  year: number;
  /** Right for the whole year (pro rata if hired / leaving during the year). */
  right: number;
  /** Earned until today. */
  accrued: number;
  carryover: number;
  carryoverExpiresOn: IsoDate | null;
  /** Carried-over days lost because they were not used before the expiry date. */
  carryoverExpired: number;
  /** Approved days already taken (up to today). */
  taken: number;
  /** Approved days not yet taken. */
  planned: number;
  /** Days in requests waiting for approval. */
  pending: number;
  /** right + carry-over still valid − taken − planned. */
  remainingYear: number;
  /** accrued + carry-over still valid − taken − planned; negative = leave taken in advance. */
  availableToday: number;
};

/**
 * Annual-leave balance on `today` (SPEC §6.10). Carried-over days are used first;
 * those not used by the expiry date are lost.
 */
export function annualBalance(opts: {
  employment: Employment;
  year: number;
  today: IsoDate;
  rounding: Rounding;
  carryover: number;
  carryoverExpiresOn: IsoDate | null;
  approved: TakenRange[];
  pending: TakenRange[];
  isHoliday: HolidayCheck;
  workDay?: WorkDayCheck;
}): AnnualBalance {
  const { employment, year, today, rounding, isHoliday, workDay } = opts;
  const yStart = iso(year, 1, 1);
  const yEnd = iso(year, 12, 31);
  const right = accruedLeave(employment, year, rounding);
  const accrued = accruedLeave(employment, year, rounding, today);
  const takenEnd = minDate(today, yEnd);
  const taken = today < yStart ? 0 : daysWithin(opts.approved, yStart, takenEnd, "working", isHoliday, workDay);
  const planned = daysWithin(opts.approved, maxDate(addDays(today, 1), yStart), yEnd, "working", isHoliday, workDay);
  const pending = daysWithin(opts.pending, yStart, yEnd, "working", isHoliday, workDay);

  let carryover = opts.carryover;
  let carryoverExpired = 0;
  const exp = opts.carryoverExpiresOn;
  if (exp && today > exp && carryover > 0) {
    const usedBefore = daysWithin(opts.approved, yStart, minDate(exp, yEnd), "working", isHoliday, workDay);
    const kept = Math.min(carryover, usedBefore);
    carryoverExpired = carryover - kept;
    carryover = kept;
  }
  return {
    year,
    right,
    accrued,
    carryover: opts.carryover,
    carryoverExpiresOn: exp,
    carryoverExpired,
    taken,
    planned,
    pending,
    remainingYear: right + carryover - taken - planned,
    availableToday: accrued + carryover - taken - planned,
  };
}

// ---------------------------------------------------------------- approvals

export type ManagerEdge = { personId: string; managerPersonId: string | null };

/** The managers above a contract's direct manager, recursively (all of them may approve, SPEC §6.10). */
export function approversFor(directManager: string | null, requester: string, edges: ManagerEdge[]): Set<string> {
  const out = new Set<string>();
  if (!directManager || directManager === requester) return out;
  const queue = [directManager];
  while (queue.length) {
    const p = queue.shift()!;
    if (out.has(p) || p === requester) continue;
    out.add(p);
    for (const e of edges) if (e.personId === p && e.managerPersonId) queue.push(e.managerPersonId);
  }
  return out;
}

/** First step of a new request: the manager, or HR directly when there is no other manager (SPEC §7.9). */
export function firstStatus(directManager: string | null, requester: string): "pending_manager" | "pending_hr" {
  return !directManager || directManager === requester ? "pending_hr" : "pending_manager";
}

/**
 * The day from which a leave can still be cancelled: only days not taken yet
 * (SPEC §6.10). Before the start: the whole leave; once started: from tomorrow;
 * after the end: nothing (null).
 */
export function earliestCancelFrom(r: TakenRange, today: IsoDate): IsoDate | null {
  if (today < r.startDate) return r.startDate;
  const tomorrow = addDays(today, 1);
  return tomorrow <= r.endDate ? tomorrow : null;
}

// ---------------------------------------------------------------- medical leave

/** The original certificate is due at HR by `day` of the month after the leave ends (SPEC §6.10). */
export function sickOriginalDue(endDate: IsoDate, day: number): IsoDate {
  const y = Number(endDate.slice(0, 4));
  const m = Number(endDate.slice(5, 7));
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return iso(ny, nm, Math.min(day, lastDayOfMonth(ny, nm)));
}

// ---------------------------------------------------------------- what managers see

/** Fields hidden from managers unless HR allows them (SPEC §2.3). */
export const SENSITIVE_FIELDS: { key: string; label: string }[] = [
  { key: "cnp", label: "CNP" },
  { key: "identity", label: "Actul de identitate și copiile lui" },
  { key: "address", label: "Domiciliul și adresa de reședință" },
  { key: "birthDate", label: "Data nașterii" },
  { key: "maritalStatus", label: "Starea civilă" },
  { key: "dependents", label: "Copiii și persoanele în întreținere" },
  { key: "salary", label: "Salariul" },
  { key: "iban", label: "IBAN-ul" },
  { key: "medical", label: "Codurile și documentele medicale" },
];

/** Allowed sensitive fields for a manager: the company rule, overridden by the manager's exceptions. */
export function allowedSensitive(companyRule: Record<string, boolean> | null | undefined, exception: Record<string, boolean> | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const f of SENSITIVE_FIELDS) {
    const v = exception && f.key in exception ? exception[f.key] : companyRule?.[f.key];
    if (v) out.add(f.key);
  }
  return out;
}

export const LEAVE_STATUS_LABELS = {
  pending_manager: "La manager",
  pending_hr: "La HR",
  approved: "Aprobată",
  rejected: "Respinsă",
  cancelled: "Anulată",
} as const;

export const LEAVE_ACTION_LABELS: Record<string, string> = {
  submitted: "Cerere trimisă",
  submitted_by_hr: "Introdusă de HR",
  manager_approved: "Aprobată de manager",
  manager_rejected: "Respinsă de manager",
  hr_approved: "Aprobată de HR",
  hr_rejected: "Respinsă de HR",
  hr_cancelled: "Anulată de HR",
  cancel_requested: "Cerere de anulare",
  cancel_manager_approved: "Anulare aprobată de manager",
  cancel_approved: "Anulare aprobată",
  cancel_rejected: "Anulare respinsă",
  withdrawn: "Retrasă de angajat",
  original_received: "Original primit",
};
