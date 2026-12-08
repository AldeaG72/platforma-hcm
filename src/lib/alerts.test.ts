import { describe, expect, it } from "vitest";
import { alertCounts, carryoverLeft, daysUntil, expirySeverity, sortAlerts } from "./alerts";

describe("alerts", () => {
  it("counts days between dates", () => {
    expect(daysUntil("2026-12-31", "2026-12-01")).toBe(30);
    expect(daysUntil("2026-11-30", "2026-12-01")).toBe(-1);
    expect(daysUntil("2027-03-01", "2027-02-27")).toBe(2);
  });
  it("flags expiries 60 days ahead and urgently 30 days ahead", () => {
    expect(expirySeverity("2027-02-05", "2026-12-01")).toBeNull();
    expect(expirySeverity("2027-01-30", "2026-12-01")).toBe("info");
    expect(expirySeverity("2026-12-31", "2026-12-01")).toBe("warning");
    expect(expirySeverity("2026-12-01", "2026-12-01")).toBe("warning");
    expect(expirySeverity("2026-11-30", "2026-12-01")).toBe("danger");
  });
  it("computes carried-over days still to use", () => {
    expect(carryoverLeft({ carryover: 5, carryoverExpired: 0, taken: 2, planned: 1 })).toBe(2);
    expect(carryoverLeft({ carryover: 5, carryoverExpired: 0, taken: 7, planned: 0 })).toBe(0);
    expect(carryoverLeft({ carryover: 5, carryoverExpired: 5, taken: 0, planned: 0 })).toBe(0);
  });
  it("sorts the most urgent first, then by date", () => {
    const sorted = sortAlerts([
      { severity: "info", date: "2026-12-02", name: "A" },
      { severity: "danger", date: null, name: "B" },
      { severity: "warning", date: "2026-12-10", name: "C" },
      { severity: "danger", date: "2026-11-01", name: "D" },
    ]);
    expect(sorted.map((a) => a.name)).toEqual(["D", "B", "C", "A"]);
    expect(alertCounts(sorted)).toEqual({ total: 4, danger: 2, warning: 1 });
  });
});
