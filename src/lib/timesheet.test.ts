import { describe, expect, it } from "vitest";
import { holidayChecker } from "./working-days";
import { cellText, closedForManagers, effectiveDay, isCloseDay, managerCloseDate, generateMonth, isScheduledDay, monthDays, monthTotals, nightHours, plannedShift, valueOn, type ScheduleDef } from "./timesheet";

const isHoliday = holidayChecker();
const fixed: ScheduleDef = { kind: "fixed", hoursPerDay: 8, startTime: "09:00", endTime: "17:30", breakMinutes: 30, weekdays: [1, 2, 3, 4, 5] };
const shifts12: ScheduleDef = {
  kind: "shifts",
  hoursPerDay: 12,
  cycleStart: "2026-12-01",
  // 12 h day, 12 h night, two days off
  cycle: [{ hours: 12, start: "07:00", end: "19:00" }, { hours: 12, start: "19:00", end: "07:00" }, { hours: 0 }, { hours: 0 }],
};
const org = () => ({ departmentId: "d1", costCenterId: null });

describe("night hours (22:00–06:00)", () => {
  it("counts the part of the shift inside the night window", () => {
    expect(nightHours("09:00", "17:30")).toBe(0);
    expect(nightHours("19:00", "07:00")).toBe(8);
    expect(nightHours("14:00", "22:00")).toBe(0);
    expect(nightHours("22:00", "06:00")).toBe(8);
    expect(nightHours("20:00", "23:30")).toBe(1.5);
    expect(nightHours("05:00", "13:00")).toBe(1);
    expect(nightHours(null, "13:00")).toBe(0);
  });
});

describe("planned shift after the schedule", () => {
  it("fixed: the working weekdays, with the contract's norm", () => {
    expect(plannedShift(fixed, "2026-12-07", 8)).toEqual({ hours: 8, start: "09:00", end: "17:30" });
    expect(plannedShift(fixed, "2026-12-05", 8)).toBeNull(); // Saturday
    // Part time 4 h: same start, end from the hours worked and the break
    expect(plannedShift(fixed, "2026-12-07", 4)).toEqual({ hours: 4, start: "09:00", end: "13:30" });
    expect(plannedShift({ ...fixed, weekdays: [1, 2, 3, 4, 5, 6] }, "2026-12-05", 8)?.hours).toBe(8);
  });

  it("no schedule: Monday to Friday", () => {
    expect(plannedShift(null, "2026-12-07", 8)).toEqual({ hours: 8, start: null, end: null });
    expect(plannedShift(null, "2026-12-06", 8)).toBeNull();
  });

  it("shifts: the cycle repeats from its start date, also backwards", () => {
    expect(plannedShift(shifts12, "2026-12-01", 8 + 4)?.start).toBe("07:00");
    expect(plannedShift(shifts12, "2026-12-02", 12)?.start).toBe("19:00");
    expect(plannedShift(shifts12, "2026-12-03", 12)).toBeNull();
    expect(plannedShift(shifts12, "2026-12-05", 12)?.start).toBe("07:00");
    expect(plannedShift(shifts12, "2026-11-30", 12)).toBeNull();
    expect(plannedShift(shifts12, "2026-11-29", 12)).toBeNull();
    expect(plannedShift(shifts12, "2026-11-28", 12)?.start).toBe("19:00");
    // Full-time norm (8 h) works the whole 12 h shift; half-time works half of it.
    expect(plannedShift(shifts12, "2026-12-01", 8)?.hours).toBe(12);
    expect(plannedShift(shifts12, "2026-12-01", 4)).toEqual({ hours: 6, start: "07:00", end: "13:00" });
  });

  it("individual: only what was entered for the day", () => {
    const ind: ScheduleDef = { kind: "individual", hoursPerDay: 8 };
    expect(plannedShift(ind, "2026-12-07", 8)).toBeNull();
    expect(plannedShift(ind, "2026-12-07", 8, { hours: 6, start: "10:00" })).toEqual({ hours: 6, start: "10:00", end: "16:00" });
  });

  it("days that count for leave: fixed schedules skip holidays, shifts do not", () => {
    expect(isScheduledDay(fixed, "2026-12-01", isHoliday)).toBe(false); // Ziua națională
    expect(isScheduledDay(fixed, "2026-12-02", isHoliday)).toBe(true);
    expect(isScheduledDay(shifts12, "2026-12-01", isHoliday)).toBe(true);
    expect(isScheduledDay(shifts12, "2026-12-03", isHoliday)).toBe(false);
  });
});

describe("month generation", () => {
  const contract = { startDate: "2020-01-01", lastDay: null, hoursPerDay: 8 };

  it("fixed schedule: hours on working days, SL on holidays, leave codes, empty weekends", () => {
    const days = generateMonth({
      month: "2026-12",
      contract,
      schedule: fixed,
      isHoliday,
      leaves: [{ startDate: "2026-12-14", endDate: "2026-12-16", code: "CO", unit: "working" }],
      suspensions: [],
      orgOn: org,
    });
    expect(days).toHaveLength(31);
    const by = (d: string) => days.find((x) => x.date === d)!;
    expect(by("2026-12-01").autoCode).toBe("SL");
    expect(by("2026-12-01").plannedHours).toBe(0);
    expect(by("2026-12-02")).toMatchObject({ autoCode: null, autoHours: 8, autoStart: "09:00", autoEnd: "17:30", departmentId: "d1" });
    expect(by("2026-12-05")).toMatchObject({ plannedHours: 0, autoCode: null, autoHours: 0 });
    expect(by("2026-12-15").autoCode).toBe("CO");
    expect(by("2026-12-25").autoCode).toBe("SL");
    const totals = monthTotals(
      days.map((d) => effectiveDay(d)),
      40,
    );
    // December 2026: 23 weekdays − 3 holidays (1, 25, … 26 is Saturday) = 21 norm days; 3 CO
    expect(totals.normDays).toBe(21);
    expect(totals.codes).toEqual({ SL: 2, CO: 3 });
    expect(totals.workedDays).toBe(18);
    expect(totals.workedHours).toBe(144);
    expect(totals.mealTickets).toBe(18);
    expect(totals.mealTicketsValue).toBe(720);
  });

  it("hired and leaving in the middle of the month: days outside the contract stay empty", () => {
    const days = generateMonth({ month: "2026-12", contract: { startDate: "2026-12-10", lastDay: "2026-12-18", hoursPerDay: 8 }, schedule: fixed, isHoliday, leaves: [], suspensions: [], orgOn: org });
    expect(days.find((d) => d.date === "2026-12-09")!.employed).toBe(false);
    expect(days.find((d) => d.date === "2026-12-21")!.employed).toBe(false);
    const totals = monthTotals(days.map((d) => effectiveDay(d)), 30);
    expect(totals.workedDays).toBe(7); // 10, 11, 14–18
    expect(totals.mealTickets).toBe(7);
  });

  it("CM over calendar days wins over a legal holiday; a suspension wins over everything", () => {
    const days = generateMonth({
      month: "2026-12",
      contract,
      schedule: fixed,
      isHoliday,
      leaves: [{ startDate: "2026-11-28", endDate: "2026-12-03", code: "CM", unit: "calendar" }],
      suspensions: [{ startDate: "2026-12-21", endDate: null, code: "CIC" }],
      orgOn: org,
    });
    expect(days.find((d) => d.date === "2026-12-01")!.autoCode).toBe("CM");
    expect(days.find((d) => d.date === "2026-12-04")!.autoCode).toBeNull();
    expect(days.find((d) => d.date === "2026-12-25")!.autoCode).toBe("CIC");
    expect(days.find((d) => d.date === "2026-12-26")!.autoCode).toBeNull(); // Saturday
  });

  it("shifts: work on holidays and weekends is marked for the bonus, night hours computed", () => {
    const days = generateMonth({ month: "2026-12", contract: { ...contract, hoursPerDay: 12 }, schedule: shifts12, isHoliday, leaves: [], suspensions: [], orgOn: org });
    const d1 = days.find((d) => d.date === "2026-12-01")!; // holiday, day shift
    expect(d1).toMatchObject({ autoCode: null, autoHours: 12, autoWeekendHolidayHours: 12, autoNightHours: 0 });
    const d2 = days.find((d) => d.date === "2026-12-02")!;
    expect(d2).toMatchObject({ autoHours: 12, autoNightHours: 8, autoWeekendHolidayHours: 0 });
    const d6 = days.find((d) => d.date === "2026-12-06")!; // Sunday, night shift
    expect(d6.autoWeekendHolidayHours).toBe(12);
    const totals = monthTotals(days.map((d) => effectiveDay(d)), null);
    expect(totals.workedDays).toBe(16);
    expect(totals.mealTickets).toBe(0); // no nominal value on the contract
  });

  it("individual schedule: what was entered becomes the plan", () => {
    const individual = new Map([["2026-12-07", { hours: 10, start: "08:00", end: "18:00" }]]);
    const days = generateMonth({ month: "2026-12", contract, schedule: { kind: "individual", hoursPerDay: 8 }, isHoliday, leaves: [], suspensions: [], individual, orgOn: org });
    expect(days.filter((d) => d.plannedHours > 0)).toHaveLength(1);
    expect(days.find((d) => d.date === "2026-12-07")!.autoHours).toBe(10);
  });

  it("department per day after a transfer within the month", () => {
    const changes = [{ effectiveDate: "2026-12-15", oldValue: "d1", newValue: "d2", status: "applied" }];
    const days = generateMonth({
      month: "2026-12",
      contract,
      schedule: fixed,
      isHoliday,
      leaves: [],
      suspensions: [],
      orgOn: (d) => ({ departmentId: valueOn("d2", changes, d), costCenterId: null }),
    });
    expect(days.find((d) => d.date === "2026-12-14")!.departmentId).toBe("d1");
    expect(days.find((d) => d.date === "2026-12-15")!.departmentId).toBe("d2");
  });
});

describe("manual entries", () => {
  const [g] = generateMonth({ month: "2026-12", contract: { startDate: "2020-01-01", lastDay: null, hoursPerDay: 8 }, schedule: fixed, isHoliday, leaves: [], suspensions: [], orgOn: org }).filter((d) => d.date === "2026-12-02");

  it("an unexcused absence: no hours, no meal ticket", () => {
    const d = effectiveDay(g, { code: "NE" });
    expect(d).toMatchObject({ code: "NE", hours: 0, start: null });
    expect(monthTotals([d], 40)).toMatchObject({ unexcused: 1, workedDays: 0, mealTickets: 0 });
    expect(cellText(d)).toBe("NE");
  });

  it("overtime paid or compensated with time off; corrected hours and times", () => {
    const d = effectiveDay(g, { overtimeHours: 2, overtimeMode: "time_off", endTime: "23:30" });
    expect(d).toMatchObject({ hours: 8, overtime: 2, overtimeMode: "time_off", end: "23:30", night: 1.5, edited: true });
    expect(cellText(d)).toBe("8+2");
    const t = monthTotals([d, effectiveDay(g, { overtimeHours: 1.5 })], null);
    expect(t).toMatchObject({ overtimeTimeOff: 2, overtimePaid: 1.5 });
  });

  it("a generated code cleared by hand means the day was worked", () => {
    const [sl] = generateMonth({ month: "2026-12", contract: { startDate: "2020-01-01", lastDay: null, hoursPerDay: 8 }, schedule: { ...fixed, kind: "fixed" }, isHoliday, leaves: [{ startDate: "2026-12-03", endDate: "2026-12-03", code: "CO", unit: "working" }], suspensions: [], orgOn: org }).filter((d) => d.date === "2026-12-03");
    const d = effectiveDay(sl, { code: "" });
    expect(d).toMatchObject({ code: null, hours: 8 });
  });
});

describe("helpers", () => {
  it("month days", () => {
    expect(monthDays("2028-02")).toHaveLength(29);
    expect(monthDays("2026-02")[27]).toBe("2026-02-28");
  });
  it("value on a date from the history", () => {
    const ch = [
      { effectiveDate: "2026-03-01", oldValue: "a", newValue: "b", status: "applied" },
      { effectiveDate: "2026-06-01", oldValue: "b", newValue: "c", status: "applied" },
      { effectiveDate: "2027-01-01", oldValue: "c", newValue: "d", status: "scheduled" },
    ];
    expect(valueOn("c", ch, "2026-01-15")).toBe("a");
    expect(valueOn("c", ch, "2026-04-15")).toBe("b");
    expect(valueOn("c", ch, "2026-12-15")).toBe("c");
    expect(valueOn("x", [], "2026-12-15")).toBe("x");
  });
});

describe("shift cycle text", () => {
  it("parses intervals, hours and rest days", async () => {
    const { parseCycle, formatCycle } = await import("./timesheet");
    const r = parseCycle("07:00-19:00\n19:00-07:00\nL\nliber");
    expect(r).toEqual({ ok: true, cycle: [{ hours: 12, start: "07:00", end: "19:00" }, { hours: 12, start: "19:00", end: "07:00" }, { hours: 0 }, { hours: 0 }] });
    expect(parseCycle("8; 8; 0").ok).toBe(true);
    expect(parseCycle("L\nL").ok).toBe(false);
    expect(parseCycle("abc").ok).toBe(false);
    expect(formatCycle([{ hours: 12, start: "07:00", end: "19:00" }, { hours: 0 }])).toBe("12 07:00-19:00\nL");
    expect(parseCycle(formatCycle([{ hours: 12, start: "07:00", end: "19:00" }, { hours: 0 }]))).toEqual({ ok: true, cycle: [{ hours: 12, start: "07:00", end: "19:00" }, { hours: 0 }] });
  });
});

describe("automatic close for managers", () => {
  it("closes on the chosen day of the following month", () => {
    expect(managerCloseDate("2027-03", 3)).toBe("2027-04-03");
    expect(managerCloseDate("2027-12", 28)).toBe("2028-01-28");
    expect(closedForManagers("2027-03", 3, "2027-04-02")).toBe(false);
    expect(closedForManagers("2027-03", 3, "2027-04-03")).toBe(true);
    expect(closedForManagers("2027-03", null, "2030-01-01")).toBe(false);
    expect([0, 1, 28, 29, 2.5].map(isCloseDay)).toEqual([false, true, true, false, false]);
  });
});
