import { describe, expect, it } from "vitest";
import {
  durationText,
  lastWorkedDay,
  leaveEarned,
  proposedResignationDate,
  suggestedNumber,
  suspendedOn,
  TERMINATION_BASES,
} from "./employment-events";
import { holidayChecker } from "./working-days";

const ro = holidayChecker();

describe("termination dates", () => {
  it("last worked day is the day before the termination date, across months and years", () => {
    expect(lastWorkedDay("2027-03-01")).toBe("2027-02-28");
    expect(lastWorkedDay("2028-01-01")).toBe("2027-12-31");
  });

  it("resignation: notice in working days runs from the day after the request; termination is the next day", () => {
    // Request Friday 2027-03-05, 20 working days → Mon 08.03 … Fri 02.04 → termination Sat 03.04.
    expect(proposedResignationDate("2027-03-05", 20, ro)).toBe("2027-04-03");
    // Legal holidays are skipped: 1 May 2028 (Monday, also Labour Day) is not counted.
    expect(proposedResignationDate("2028-04-28", 1, ro)).toBe("2028-05-03");
    expect(proposedResignationDate("2027-03-05", 0, ro)).toBe("2027-03-06");
  });

  it("annual leave earned in the termination year is pro rata to the days worked", () => {
    expect(leaveEarned(21, "2020-01-01", "2027-12-31")).toBe(21);
    expect(leaveEarned(21, "2020-01-01", "2027-06-30")).toBe(10); // 181/365 × 21 = 10.4
    expect(leaveEarned(20, "2027-07-01", "2027-12-31")).toBe(10); // started mid-year
    expect(leaveEarned(20, "2027-07-01", "2027-06-30")).toBe(0);
  });

  it("every legal basis has a category and, except the manual one, a text for the decision", () => {
    for (const b of TERMINATION_BASES) {
      expect(["voluntary", "employer", "law"]).toContain(b.category);
      if (b.code !== "other") expect(b.legal).toMatch(/^art\. .*Codul muncii/);
    }
    expect(TERMINATION_BASES.find((b) => b.code === "art81_1")?.usesNotice).toBe(true);
  });
});

describe("suspensions", () => {
  const s = { startDate: "2027-03-01", plannedEndDate: "2027-03-31", resumedOn: null };
  it("covers the days from the start to the planned end, or until the day before resumption", () => {
    expect(suspendedOn(s, "2027-02-28")).toBe(false);
    expect(suspendedOn(s, "2027-03-01")).toBe(true);
    expect(suspendedOn(s, "2027-03-31")).toBe(true);
    expect(suspendedOn(s, "2027-04-01")).toBe(false);
    expect(suspendedOn({ ...s, resumedOn: "2027-03-15" }, "2027-03-14")).toBe(true);
    expect(suspendedOn({ ...s, resumedOn: "2027-03-15" }, "2027-03-15")).toBe(false);
    expect(suspendedOn({ ...s, plannedEndDate: null }, "2030-01-01")).toBe(true);
  });

  it("writes the duration for the decision", () => {
    expect(durationText("2027-03-01", "2027-03-31")).toBe("31 zile calendaristice");
    expect(durationText("2027-03-01", "2027-03-01")).toBe("1 zi calendaristică");
    expect(durationText("2027-03-01", null)).toContain("nedeterminată");
  });
});

describe("registers", () => {
  it("proposes the last number + 1, never below the start number", () => {
    expect(suggestedNumber(1, [])).toBe(1);
    expect(suggestedNumber(100, [])).toBe(100);
    expect(suggestedNumber(1, [3, 7, 5])).toBe(8);
    expect(suggestedNumber(50, [3])).toBe(50);
  });
});
