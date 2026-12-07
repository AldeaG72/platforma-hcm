import "server-only";
// The employee's working days after their schedule (SPEC §7.2), used by leave
// counting and by the timesheet. Monday–Friday schedules keep the default rule.
import { and, eq, gt, isNotNull } from "drizzle-orm";
import { type contract, timesheetDay, workSchedule } from "@/db/schema";
import type { Tx } from "@/db/context";
import type { IsoDate } from "@/lib/dates";
import type { WorkDayCheck } from "@/lib/leave";
import { isScheduledDay, type ScheduleDef, type ShiftDay } from "@/lib/timesheet";
import type { HolidayCheck } from "@/lib/working-days";

type ContractRow = Pick<typeof contract.$inferSelect, "id" | "workScheduleId">;

export function scheduleDef(row: typeof workSchedule.$inferSelect | null | undefined): ScheduleDef | null {
  if (!row) return null;
  return {
    kind: row.kind,
    hoursPerDay: row.hoursPerDay,
    startTime: row.startTime,
    endTime: row.endTime,
    breakMinutes: row.breakMinutes,
    weekdays: row.weekdays,
    cycle: row.cycle,
    cycleStart: row.cycleStart,
  };
}

const isMondayToFriday = (s: ScheduleDef) => s.kind === "fixed" && (!s.weekdays?.length || s.weekdays.slice().sort().join() === "1,2,3,4,5");

/** Shifts entered for an individual schedule, by date. */
export async function individualPlan(tx: Tx, contractId: string): Promise<Map<IsoDate, ShiftDay>> {
  const rows = await tx
    .select({ date: timesheetDay.date, hours: timesheetDay.planHours, start: timesheetDay.planStart, end: timesheetDay.planEnd })
    .from(timesheetDay)
    .where(and(eq(timesheetDay.contractId, contractId), isNotNull(timesheetDay.planHours), gt(timesheetDay.planHours, 0)));
  return new Map(rows.map((r) => [r.date, { hours: Number(r.hours), start: r.start, end: r.end }]));
}

/**
 * The working-day rule of a contract, or undefined for the default Monday–Friday rule.
 * Individual schedules with nothing entered yet fall back to Monday–Friday (de confirmat).
 */
export async function workDayFor(tx: Tx, c: ContractRow, isHoliday: HolidayCheck): Promise<WorkDayCheck | undefined> {
  if (!c.workScheduleId) return undefined;
  const [row] = await tx.select().from(workSchedule).where(eq(workSchedule.id, c.workScheduleId));
  const def = scheduleDef(row);
  if (!def || isMondayToFriday(def)) return undefined;
  if (def.kind === "shifts" && !(def.cycle?.length && def.cycleStart)) return undefined;
  if (def.kind === "individual") {
    const plan = await individualPlan(tx, c.id);
    if (!plan.size) return undefined;
    return (d) => isScheduledDay(def, d, isHoliday, plan.get(d));
  }
  return (d) => isScheduledDay(def, d, isHoliday);
}
