import { describe, expect, it } from "vitest";
import {
  accruedLeave,
  allowedSensitive,
  annualBalance,
  approversFor,
  carryoverExpiry,
  countLeaveDays,
  DEFAULT_LEAVE_TYPES,
  earliestCancelFrom,
  firstStatus,
  roundDays,
  sickOriginalDue,
} from "./leave";
import { holidayChecker } from "./working-days";

const ro = holidayChecker();

describe("counting leave days", () => {
  it("working days skip weekends and legal holidays; calendar days count everything", () => {
    // Mon 28.12.2026 – Fri 08.01.2027: 1, 6, 7 January are holidays (2 is a Saturday) → 7 working days.
    expect(countLeaveDays("2026-12-28", "2027-01-08", "working", ro)).toBe(7);
    expect(countLeaveDays("2026-12-28", "2027-01-08", "calendar", ro)).toBe(12);
    expect(countLeaveDays("2027-03-06", "2027-03-07", "working", ro)).toBe(0);
    expect(countLeaveDays("2027-03-08", "2027-03-07", "working", ro)).toBe(0);
  });

  it("default types follow SPEC §6.10", () => {
    const days = Object.fromEntries(DEFAULT_LEAVE_TYPES.map((t) => [t.key, t.eventDays]));
    expect(days).toMatchObject({ paternal: 10, childcare_course: 5, marriage_own: 5, marriage_child: 2, death_1: 3, death_2: 1, blood: 1 });
    expect(DEFAULT_LEAVE_TYPES.find((t) => t.key === "cm")).toMatchObject({ documentRequired: true, unit: "calendar" });
  });
});

describe("annual leave accrual", () => {
  const full = { annualDays: 21, startDate: "2020-01-01" };
  it("accrues monthly; the right for the year is the full number", () => {
    expect(accruedLeave(full, 2027, "nearest")).toBe(21);
    expect(accruedLeave(full, 2027, "nearest", "2027-03-15")).toBe(5); // 3 × 1.75 = 5.25
    expect(accruedLeave(full, 2027, "up", "2027-03-15")).toBe(6);
    expect(accruedLeave(full, 2027, "down", "2027-02-01")).toBe(3); // 3.5
    expect(accruedLeave(full, 2027, "nearest", "2026-12-31")).toBe(0);
  });

  it("is pro rata for hiring and termination during the year, and inside the month", () => {
    expect(accruedLeave({ annualDays: 24, startDate: "2027-07-01" }, 2027, "nearest")).toBe(12);
    // Hired 16.04: April counts 15/30 of a month.
    expect(accruedLeave({ annualDays: 24, startDate: "2027-04-16" }, 2027, "nearest", "2027-04-30")).toBe(1);
    expect(accruedLeave({ annualDays: 24, startDate: "2020-01-01", endDate: "2027-03-31" }, 2027, "nearest")).toBe(6);
  });

  it("rounding rule", () => {
    expect(roundDays(10.5, "nearest")).toBe(11);
    expect(roundDays(10.49, "nearest")).toBe(10);
    expect(roundDays(9.9999999999, "down")).toBe(10);
  });
});

describe("annual balance", () => {
  const base = { employment: { annualDays: 24, startDate: "2020-01-01" }, year: 2027, rounding: "nearest" as const, isHoliday: ro, pending: [] };

  it("available today = accrued + carry-over − taken − planned; may go negative (leave in advance)", () => {
    const b = annualBalance({
      ...base,
      today: "2027-02-10",
      carryover: 2,
      carryoverExpiresOn: "2028-06-30",
      approved: [
        { startDate: "2027-01-11", endDate: "2027-01-15" }, // 5 taken
        { startDate: "2027-03-01", endDate: "2027-03-05" }, // 5 planned
      ],
    });
    expect(b).toMatchObject({ right: 24, accrued: 4, taken: 5, planned: 5, remainingYear: 16, availableToday: -4, carryoverExpired: 0 });
  });

  it("carried-over days not used before the expiry date are lost", () => {
    const opts = { ...base, carryover: 6, carryoverExpiresOn: "2027-06-30", approved: [{ startDate: "2027-05-10", endDate: "2027-05-13" }] }; // 4 days in May
    expect(annualBalance({ ...opts, today: "2027-06-30" }).carryoverExpired).toBe(0);
    const after = annualBalance({ ...opts, today: "2027-07-01" });
    expect(after.carryoverExpired).toBe(2);
    expect(after.remainingYear).toBe(24 + 4 - 4);
  });

  it("a leave over New Year counts only its days in the year", () => {
    const b = annualBalance({ ...base, today: "2027-12-01", carryover: 0, carryoverExpiresOn: null, approved: [{ startDate: "2027-12-27", endDate: "2028-01-07" }] });
    expect(b.planned).toBe(5); // 27–31 December
  });

  it("carry-over expires 18 months after the end of the year it was earned in", () => {
    expect(carryoverExpiry(2027, 18)).toBe("2028-06-30");
    expect(carryoverExpiry(2027, 12)).toBe("2027-12-31");
  });
});

describe("approvals", () => {
  const edges = [
    { personId: "ana", managerPersonId: "dan" },
    { personId: "dan", managerPersonId: "eva" },
    { personId: "eva", managerPersonId: null },
  ];
  it("the direct manager and everyone above may approve", () => {
    expect([...approversFor("dan", "ana", edges)]).toEqual(["dan", "eva"]);
    expect(firstStatus("dan", "ana")).toBe("pending_manager");
  });
  it("without a manager, or being one's own manager, the request goes straight to HR", () => {
    expect(approversFor(null, "eva", edges).size).toBe(0);
    expect(firstStatus(null, "eva")).toBe("pending_hr");
    expect(firstStatus("eva", "eva")).toBe("pending_hr");
  });
});

describe("cancellation and medical certificates", () => {
  const r = { startDate: "2027-03-08", endDate: "2027-03-12" };
  it("only days not taken yet can be cancelled", () => {
    expect(earliestCancelFrom(r, "2027-03-01")).toBe("2027-03-08");
    expect(earliestCancelFrom(r, "2027-03-09")).toBe("2027-03-10");
    expect(earliestCancelFrom(r, "2027-03-12")).toBeNull();
  });
  it("the original is due by the 5th of the next month", () => {
    expect(sickOriginalDue("2027-03-20", 5)).toBe("2027-04-05");
    expect(sickOriginalDue("2027-12-02", 5)).toBe("2028-01-05");
  });
});

describe("what managers see", () => {
  it("company rule, then the manager's exception", () => {
    expect([...allowedSensitive(null, null)]).toEqual([]);
    expect([...allowedSensitive({ birthDate: true, salary: true }, { salary: false, iban: true })].sort()).toEqual(["birthDate", "iban"]);
  });
});
