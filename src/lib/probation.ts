// Probation period – maximum length and end date (Codul muncii art. 31, 32; SPEC §6.2).
//
// Indefinite contract:  execution 90 calendar days, management 120 calendar days.
// Fixed-term contract:  ≤ 3 months → 5 working days; 3–6 months → 15 working days;
//                       > 6 months → 30 working days (45 for management).
// Assumption (to be confirmed by the product owner, see docs/PROGRESS.md):
// management positions on fixed-term contracts of ≤ 6 months use the execution thresholds.
import { addDays, type IsoDate } from "./dates";
import { addMonths, nthWorkingDay, type HolidayCheck } from "./working-days";

export type DurationType = "indefinite" | "fixed";
export type FunctionType = "execution" | "management";
export type ProbationUnit = "calendar" | "working";

export type ProbationRule = { maxDays: number; unit: ProbationUnit; label: string };

export function probationRule(opts: {
  durationType: DurationType;
  functionType: FunctionType;
  startDate: IsoDate;
  endDate?: IsoDate | null;
}): ProbationRule {
  const mgmt = opts.functionType === "management";
  if (opts.durationType === "indefinite") {
    return mgmt
      ? { maxDays: 120, unit: "calendar", label: "Durată nedeterminată, funcție de conducere: maximum 120 de zile calendaristice." }
      : { maxDays: 90, unit: "calendar", label: "Durată nedeterminată, funcție de execuție: maximum 90 de zile calendaristice." };
  }
  if (!opts.endDate) throw new Error("A fixed-term contract needs an end date");
  // "≤ 3 months": the contract ends no later than the day before the same date 3 months later.
  if (opts.endDate <= addDays(addMonths(opts.startDate, 3), -1)) {
    return { maxDays: 5, unit: "working", label: "Durată determinată de cel mult 3 luni: maximum 5 zile lucrătoare." };
  }
  if (opts.endDate <= addDays(addMonths(opts.startDate, 6), -1)) {
    return { maxDays: 15, unit: "working", label: "Durată determinată între 3 și 6 luni: maximum 15 zile lucrătoare." };
  }
  return mgmt
    ? { maxDays: 45, unit: "working", label: "Durată determinată peste 6 luni, funcție de conducere: maximum 45 de zile lucrătoare." }
    : { maxDays: 30, unit: "working", label: "Durată determinată peste 6 luni, funcție de execuție: maximum 30 de zile lucrătoare." };
}

/** Last day of probation, counting from the contract start date (inclusive). */
export function probationEndDate(startDate: IsoDate, days: number, unit: ProbationUnit, isHoliday: HolidayCheck): IsoDate | null {
  if (days <= 0) return null;
  return unit === "calendar" ? addDays(startDate, days - 1) : nthWorkingDay(startDate, days, isHoliday);
}

export const PROBATION_UNIT_LABELS: Record<ProbationUnit, string> = {
  calendar: "zile calendaristice",
  working: "zile lucrătoare",
};
