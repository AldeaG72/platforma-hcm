// Working days for the standard Monday–Friday schedule, excluding the
// company's holiday calendar. Schedule-specific calculations (shifts,
// individual schedules) come with the leave and timesheet stages.
import { addDays, parseIso, weekday, type IsoDate } from "./dates";
import { companyHolidays, type HolidayOverride } from "./holidays";

export type HolidayCheck = (date: IsoDate) => boolean;

/** Holiday predicate for a company, built lazily per year. */
export function holidayChecker(overrides: HolidayOverride[] = []): HolidayCheck {
  const byYear = new Map<number, Set<string>>();
  return (date) => {
    const year = Number(date.slice(0, 4));
    let set = byYear.get(year);
    if (!set) {
      set = new Set(companyHolidays(year, overrides).map((h) => h.date));
      byYear.set(year, set);
    }
    return set.has(date);
  };
}

export function isWorkingDay(date: IsoDate, isHoliday: HolidayCheck): boolean {
  const wd = weekday(date);
  return wd !== 0 && wd !== 6 && !isHoliday(date);
}

/** The date of the n-th working day counted from `start` (inclusive). */
export function nthWorkingDay(start: IsoDate, n: number, isHoliday: HolidayCheck): IsoDate {
  if (n < 1) throw new Error("n must be ≥ 1");
  let date = start;
  let count = 0;
  for (;;) {
    if (isWorkingDay(date, isHoliday)) count++;
    if (count === n) return date;
    date = addDays(date, 1);
  }
}

/** Number of working days in [from, to], both inclusive. */
export function countWorkingDays(from: IsoDate, to: IsoDate, isHoliday: HolidayCheck): number {
  if (parseIso(to) < parseIso(from)) return 0;
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkingDay(d, isHoliday)) n++;
  return n;
}

/** Same day of month `months` later (clamped to the month's last day). */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const d = parseIso(date);
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}
