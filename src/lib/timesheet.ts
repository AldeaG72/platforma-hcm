// Timesheet rules (SPEC §6.11, §7.2, §7.4, §7.5) as pure functions: the planned
// shift of a day after the employee's schedule, night hours, the generated month
// (leave, holidays, suspensions, employment dates, department per day), the
// effective value of a day after manual entries, totals and meal tickets.
import { addDays, parseIso, weekday, type IsoDate } from "./dates";
import type { HolidayCheck } from "./working-days";

export type ShiftDay = { hours: number; start?: string | null; end?: string | null };

export type ScheduleDef = {
  kind: "fixed" | "shifts" | "individual";
  hoursPerDay: number;
  startTime?: string | null;
  endTime?: string | null;
  breakMinutes?: number | null;
  /** 1 = Monday … 7 = Sunday. */
  weekdays?: number[] | null;
  cycle?: ShiftDay[] | null;
  cycleStart?: IsoDate | null;
};

/** Daily norm of a full-time contract (Codul muncii art. 112). */
export const FULL_TIME_HOURS = 8;

export type PlannedShift = { hours: number; start: string | null; end: string | null };

/** Codes shown in the timesheet. Leave codes come from the leave types of the company. */
export const TIMESHEET_CODES: Record<string, string> = {
  CO: "Concediu de odihnă",
  CM: "Concediu medical",
  CFP: "Concediu fără plată",
  CP: "Concediu paternal",
  EF: "Eveniment familial",
  DS: "Donare de sânge",
  CS: "Concediu pentru studii",
  SL: "Sărbătoare legală",
  NE: "Absență nemotivată",
  CIC: "Concediu pentru creșterea copilului",
  M: "Concediu de maternitate",
  FP: "Formare profesională",
  ST: "Întreruperea activității (șomaj tehnic)",
  SUS: "Contract suspendat",
};

/** Codes HR or the manager may set by hand on a day. */
export const MANUAL_CODES = ["NE", "CO", "CM", "CFP", "EF", "DS", "CS", "CP", "SL"] as const;

/** Timesheet code of a suspension (de confirmat: codes used by the payroll provider). */
export const SUSPENSION_CODES: Record<string, string> = {
  child_care: "CIC",
  sick_child: "CM",
  unpaid_leave: "CFP",
  training: "FP",
  maternity: "M",
  technical: "ST",
  other: "SUS",
};

/** ISO weekday, 1 = Monday … 7 = Sunday. */
export const isoWeekday = (date: IsoDate) => weekday(date) || 7;
const isWeekend = (date: IsoDate) => weekday(date) === 0 || weekday(date) === 6;
const daysBetween = (a: IsoDate, b: IsoDate) => Math.round((parseIso(b).getTime() - parseIso(a).getTime()) / 86_400_000);
const round2 = (n: number) => Math.round(n * 100) / 100;

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const fromMinutes = (min: number) => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** End time = start + worked hours + break (used when the contract has fewer hours than the schedule). */
export function endFor(start: string, hours: number, breakMinutes = 0): string {
  return fromMinutes(toMinutes(start) + Math.round(hours * 60) + breakMinutes);
}

/** Hours between 22:00 and 06:00 (Codul muncii art. 125) in a shift; the shift may cross midnight. */
export function nightHours(start: string | null | undefined, end: string | null | undefined): number {
  if (!start || !end) return 0;
  const s = toMinutes(start);
  let e = toMinutes(end);
  if (e <= s) e += 1440;
  // Night windows over two days: [-120, 360), [1320, 1800), [2760, 3240).
  const windows: [number, number][] = [
    [-120, 360],
    [1320, 1800],
    [2760, 3240],
  ];
  let minutes = 0;
  for (const [a, b] of windows) minutes += Math.max(0, Math.min(e, b) - Math.max(s, a));
  return round2(minutes / 60);
}

/**
 * The shift planned on `date`, or null for a rest day.
 * `contractHours` is the daily norm of the contract (part time works fewer hours on the same days).
 * Individual schedules take the shift entered for that day (null when nothing was entered).
 */
export function plannedShift(schedule: ScheduleDef | null, date: IsoDate, contractHours: number, individual?: ShiftDay | null): PlannedShift | null {
  const kind = schedule?.kind ?? "fixed";
  if (kind === "individual") {
    if (!individual || !(individual.hours > 0)) return null;
    return { hours: individual.hours, start: individual.start ?? null, end: individual.end ?? (individual.start ? endFor(individual.start, individual.hours) : null) };
  }
  if (kind === "shifts" && schedule?.cycle?.length && schedule.cycleStart) {
    const n = schedule.cycle.length;
    const entry = schedule.cycle[((daysBetween(schedule.cycleStart, date) % n) + n) % n];
    if (!(entry.hours > 0)) return null;
    // A part-time contract (fewer than 8 h a day) works its share of each shift.
    const scale = contractHours > 0 && contractHours < FULL_TIME_HOURS ? contractHours / FULL_TIME_HOURS : 1;
    const hours = round2(entry.hours * scale);
    const start = entry.start ?? null;
    return { hours, start, end: start ? (scale < 1 ? endFor(start, hours) : (entry.end ?? endFor(start, hours))) : null };
  }
  const weekdays = schedule?.weekdays?.length ? schedule.weekdays : [1, 2, 3, 4, 5];
  if (!weekdays.includes(isoWeekday(date))) return null;
  const start = schedule?.startTime ?? null;
  const fullDay = !schedule || contractHours >= schedule.hoursPerDay;
  const end = start ? (fullDay && schedule?.endTime ? schedule.endTime : endFor(start, contractHours, schedule?.breakMinutes ?? 0)) : null;
  return { hours: contractHours, start, end };
}

/** Whether a day counts as a working day for leave (the employee's own schedule). */
export function isScheduledDay(schedule: ScheduleDef | null, date: IsoDate, isHoliday: HolidayCheck, individual?: ShiftDay | null): boolean {
  const kind = schedule?.kind ?? "fixed";
  const shift = plannedShift(schedule, date, FULL_TIME_HOURS, individual);
  if (!shift) return false;
  // Fixed schedules do not work on legal holidays; shifts do (the hours get a bonus).
  return kind === "fixed" ? !isHoliday(date) : true;
}

export type LeaveSpan = { startDate: IsoDate; endDate: IsoDate; code: string; unit: "working" | "calendar" };
export type SuspensionSpan = { startDate: IsoDate; endDate: IsoDate | null; code: string };
export type OrgOnDay = { departmentId: string | null; costCenterId: string | null };

export type GeneratedDay = {
  date: IsoDate;
  employed: boolean;
  plannedHours: number;
  autoCode: string | null;
  autoHours: number;
  autoStart: string | null;
  autoEnd: string | null;
  autoNightHours: number;
  autoWeekendHolidayHours: number;
  departmentId: string | null;
  costCenterId: string | null;
};

export function monthDays(month: string): IsoDate[] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

export const isValidMonth = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);

export function shiftMonthKey(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * Generates one contract's month. Precedence on a planned day: outside the contract
 * → suspension → leave over calendar days (CM) → legal holiday on a fixed schedule (SL)
 * → leave over working days → worked. Codes are written only on planned days;
 * rest days stay empty (de confirmat for CM over weekends).
 */
export function generateMonth(input: {
  month: string;
  contract: { startDate: IsoDate; lastDay: IsoDate | null; hoursPerDay: number };
  schedule: ScheduleDef | null;
  isHoliday: HolidayCheck;
  leaves: LeaveSpan[];
  suspensions: SuspensionSpan[];
  individual?: Map<IsoDate, ShiftDay>;
  orgOn: (date: IsoDate) => OrgOnDay;
}): GeneratedDay[] {
  const { contract, schedule, isHoliday } = input;
  const kind = schedule?.kind ?? "fixed";
  return monthDays(input.month).map((date) => {
    const org = input.orgOn(date);
    const base: GeneratedDay = {
      date,
      employed: date >= contract.startDate && (!contract.lastDay || date <= contract.lastDay),
      plannedHours: 0,
      autoCode: null,
      autoHours: 0,
      autoStart: null,
      autoEnd: null,
      autoNightHours: 0,
      autoWeekendHolidayHours: 0,
      departmentId: org.departmentId,
      costCenterId: org.costCenterId,
    };
    if (!base.employed) return base;
    const shift = plannedShift(schedule, date, contract.hoursPerDay, input.individual?.get(date));
    if (!shift) return base;
    base.plannedHours = shift.hours;
    base.autoStart = shift.start;
    base.autoEnd = shift.end;
    const holiday = isHoliday(date);
    const susp = input.suspensions.find((s) => s.startDate <= date && (!s.endDate || date <= s.endDate));
    const leave = input.leaves.find((l) => l.startDate <= date && date <= l.endDate);
    const code = susp
      ? susp.code
      : leave?.unit === "calendar"
        ? leave.code
        : holiday && kind === "fixed"
          ? "SL"
          : leave
            ? leave.code
            : null;
    if (code) {
      base.autoCode = code;
      if (code === "SL") base.plannedHours = 0; // a legal holiday is not part of the month's norm
      return base;
    }
    base.autoHours = shift.hours;
    base.autoNightHours = nightHours(shift.start, shift.end);
    if (holiday || isWeekend(date)) base.autoWeekendHolidayHours = shift.hours;
    return base;
  });
}

/** What HR or the manager entered on a day (null = keep the generated value). */
export type DayEntry = {
  code?: string | null;
  workedHours?: number | null;
  startTime?: string | null;
  endTime?: string | null;
  nightHours?: number | null;
  weekendHolidayHours?: number | null;
  overtimeHours?: number | null;
  overtimeMode?: "paid" | "time_off" | null;
};

export type EffectiveDay = {
  date: IsoDate;
  employed: boolean;
  plannedHours: number;
  code: string | null;
  hours: number;
  start: string | null;
  end: string | null;
  night: number;
  weekendHoliday: number;
  overtime: number;
  overtimeMode: "paid" | "time_off" | null;
  edited: boolean;
};

/**
 * Generated day + entries. An entered code "" means "worked" (clears a generated code);
 * any other code means absent (0 hours unless hours were entered).
 */
export function effectiveDay(g: GeneratedDay, e: DayEntry = {}): EffectiveDay {
  const code = e.code !== undefined && e.code !== null ? e.code || null : g.autoCode;
  const workedOverride = e.code === "" && g.autoCode !== null;
  const hours = e.workedHours ?? (code ? 0 : workedOverride ? g.plannedHours || 0 : g.autoHours);
  const start = code ? null : (e.startTime ?? g.autoStart);
  const end = code ? null : (e.endTime ?? g.autoEnd);
  const night = e.nightHours ?? (code ? 0 : e.startTime || e.endTime ? nightHours(start, end) : g.autoNightHours);
  const weekendHoliday = e.weekendHolidayHours ?? (code ? 0 : workedOverride ? hours : g.autoWeekendHolidayHours);
  const edited = Object.values(e).some((v) => v !== null && v !== undefined && v !== 0);
  return {
    date: g.date,
    employed: g.employed,
    plannedHours: g.plannedHours,
    code,
    hours: round2(hours),
    start: hours > 0 ? start : null,
    end: hours > 0 ? end : null,
    night: round2(night),
    weekendHoliday: round2(weekendHoliday),
    overtime: round2(e.overtimeHours ?? 0),
    overtimeMode: (e.overtimeHours ?? 0) > 0 ? (e.overtimeMode ?? "paid") : null,
    edited,
  };
}

export type MonthTotals = {
  /** Planned working days of the month (the norm). */
  normDays: number;
  normHours: number;
  workedDays: number;
  workedHours: number;
  codes: Record<string, number>;
  overtimePaid: number;
  overtimeTimeOff: number;
  night: number;
  weekendHoliday: number;
  unexcused: number;
  mealTickets: number;
  mealTicketsValue: number;
};

/**
 * Totals of one contract's month. Meal tickets = days actually worked (absences do
 * not count); none without a nominal value on the contract (SPEC §6.11).
 */
export function monthTotals(days: EffectiveDay[], mealTicketValue: number | null): MonthTotals {
  const t: MonthTotals = { normDays: 0, normHours: 0, workedDays: 0, workedHours: 0, codes: {}, overtimePaid: 0, overtimeTimeOff: 0, night: 0, weekendHoliday: 0, unexcused: 0, mealTickets: 0, mealTicketsValue: 0 };
  for (const d of days) {
    if (!d.employed) continue;
    if (d.plannedHours > 0) {
      t.normDays++;
      t.normHours += d.plannedHours;
    }
    if (d.code) t.codes[d.code] = (t.codes[d.code] ?? 0) + 1;
    if (d.code === "NE") t.unexcused++;
    if (!d.code && d.hours > 0) {
      t.workedDays++;
      t.workedHours += d.hours;
    }
    if (d.overtimeMode === "time_off") t.overtimeTimeOff += d.overtime;
    else t.overtimePaid += d.overtime;
    t.night += d.night;
    t.weekendHoliday += d.weekendHoliday;
  }
  t.normHours = round2(t.normHours);
  t.workedHours = round2(t.workedHours);
  t.night = round2(t.night);
  t.weekendHoliday = round2(t.weekendHoliday);
  t.overtimePaid = round2(t.overtimePaid);
  t.overtimeTimeOff = round2(t.overtimeTimeOff);
  if (mealTicketValue && mealTicketValue > 0) {
    t.mealTickets = t.workedDays;
    t.mealTicketsValue = round2(t.workedDays * mealTicketValue);
  }
  return t;
}

/** What a timesheet cell shows: the code, the hours, or nothing. */
export function cellText(d: EffectiveDay): string {
  if (!d.employed) return "";
  if (d.code) return d.code;
  if (d.hours > 0) return String(d.hours).replace(".", ",") + (d.overtime > 0 ? `+${String(d.overtime).replace(".", ",")}` : "");
  return "";
}

/**
 * The value of a contract field on a date, from its history: the newest applied
 * change on or before the date, else the old value of the first change after it,
 * else the current value (SPEC §7.5: department and cost centre per day).
 */
export function valueOn(current: string | null, changes: { effectiveDate: IsoDate; oldValue: string | null; newValue: string | null; status: string }[], date: IsoDate): string | null {
  const applied = changes.filter((c) => c.status === "applied").sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  const before = applied.filter((c) => c.effectiveDate <= date);
  if (before.length) return before[before.length - 1].newValue;
  const after = applied.find((c) => c.effectiveDate > date);
  return after ? after.oldValue : current;
}

/** Last day the contract is in force: the day before the termination date, or the end of a fixed term. */
export function lastContractDay(terminationDate: IsoDate | null, fixedEnd: IsoDate | null): IsoDate | null {
  return terminationDate ? addDays(terminationDate, -1) : fixedEnd;
}

export const MONTHS_RO = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];
export const monthNameRo = (month: string) => `${MONTHS_RO[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/**
 * A shift cycle written one day per line (or separated by ";"):
 * "07:00-19:00" (hours from the interval), "12 07:00-19:00", "8" or "L" / "0" for rest.
 */
export function parseCycle(text: string): { ok: true; cycle: ShiftDay[] } | { ok: false; error: string } {
  const parts = text
    .split(/[\n;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return { ok: false, error: "Scrieți cel puțin o zi a ciclului." };
  if (parts.length > 62) return { ok: false, error: "Ciclul poate avea cel mult 62 de zile." };
  const cycle: ShiftDay[] = [];
  for (const [i, p] of parts.entries()) {
    if (/^(l|liber|0|-)$/i.test(p)) {
      cycle.push({ hours: 0 });
      continue;
    }
    const m = p.match(/^(?:(\d{1,2}(?:[.,]\d{1,2})?)(?:\s+|$))?(?:(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2}))?$/);
    if (!m || (!m[1] && !m[2])) return { ok: false, error: `Ziua ${i + 1}: scrieți „07:00-19:00”, „8” sau „L” (liber).` };
    const start = m[2]?.padStart(5, "0") ?? null;
    const end = m[3]?.padStart(5, "0") ?? null;
    if ((start && !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) || (end && !/^([01]\d|2[0-3]):[0-5]\d$/.test(end))) return { ok: false, error: `Ziua ${i + 1}: oră invalidă.` };
    let hours = m[1] ? Number(m[1].replace(",", ".")) : 0;
    if (!m[1] && start && end) {
      let mins = toMinutes(end) - toMinutes(start);
      if (mins <= 0) mins += 1440;
      hours = round2(mins / 60);
    }
    if (!(hours > 0 && hours <= 24)) return { ok: false, error: `Ziua ${i + 1}: orele trebuie să fie între 0 și 24.` };
    cycle.push({ hours, start, end });
  }
  if (!cycle.some((d) => d.hours > 0)) return { ok: false, error: "Ciclul trebuie să conțină cel puțin o zi lucrată." };
  return { ok: true, cycle };
}

export function formatCycle(cycle: ShiftDay[] | null | undefined): string {
  return (cycle ?? []).map((d) => (d.hours > 0 ? (d.start && d.end ? `${d.hours} ${d.start}-${d.end}` : String(d.hours)) : "L")).join("\n");
}

export const WEEKDAY_SHORT = ["L", "Ma", "Mi", "J", "V", "S", "D"];

/** Allowed days for the automatic close (1–28, so every month has it). */
export const isCloseDay = (n: number) => Number.isInteger(n) && n >= 1 && n <= 28;

/** The day a month closes for managers: day `closeDay` of the following month. */
export function managerCloseDate(month: string, closeDay: number): IsoDate {
  return `${shiftMonthKey(month, 1)}-${String(closeDay).padStart(2, "0")}`;
}

/** Whether managers can no longer edit the month on `today` (null: no automatic close). */
export function closedForManagers(month: string, closeDay: number | null | undefined, today: IsoDate): boolean {
  return !!closeDay && today >= managerCloseDate(month, closeDay);
}
