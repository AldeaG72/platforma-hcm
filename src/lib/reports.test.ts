import { describe, expect, it } from "vitest";
import { absenteeismRate, activeOn, ageGroup, averageYears, fullYears, overlapDays, parseReportParams, seniorityBand, turnoverRate } from "./reports";

const q = (o: Record<string, string> = {}) => new URLSearchParams(o);
const TODAY = "2026-12-08";

describe("report parameters", () => {
  it("defaults and validates per report", () => {
    expect(parseReportParams("active_register", q(), TODAY)).toEqual({ ok: true, key: "active_register", params: { date: TODAY } });
    expect(parseReportParams("active_register", q({ date: "2026-02-30" }), TODAY).ok).toBe(false);
    expect(parseReportParams("turnover", q(), TODAY)).toEqual({ ok: true, key: "turnover", params: { from: "2026-01-01", to: TODAY } });
    expect(parseReportParams("turnover", q({ from: "2026-06-01", to: "2026-05-01" }), TODAY).ok).toBe(false);
    expect(parseReportParams("leave", q({ year: "2025" }), TODAY)).toEqual({ ok: true, key: "leave", params: { year: 2025 } });
    expect(parseReportParams("leave", q({ year: "abc" }), TODAY).ok).toBe(false);
    expect(parseReportParams("timesheet", q({ month: "2026-13" }), TODAY).ok).toBe(false);
    expect(parseReportParams("expiries", q(), TODAY)).toEqual({ ok: true, key: "expiries", params: { horizon: 90 } });
    expect(parseReportParams("expiries", q({ horizon: "0" }), TODAY).ok).toBe(false);
    expect(parseReportParams("nope", q(), TODAY).ok).toBe(false);
  });
});

describe("age and seniority", () => {
  it("counts full years", () => {
    expect(fullYears("1990-12-09", TODAY)).toBe(35);
    expect(fullYears("1990-12-08", TODAY)).toBe(36);
    expect(fullYears("2000-02-29", "2026-02-28")).toBe(25);
  });
  it("groups ages and seniority", () => {
    expect(ageGroup("2002-01-01", TODAY)).toBe("sub 25");
    expect(ageGroup("1991-12-08", TODAY)).toBe("35–44");
    expect(ageGroup("1960-01-01", TODAY)).toBe("55 și peste");
    expect(seniorityBand("2026-03-01", TODAY)).toBe("sub 1 an");
    expect(seniorityBand("2023-12-08", TODAY)).toBe("3–5 ani");
    expect(seniorityBand("2010-01-01", TODAY)).toBe("peste 10 ani");
  });
});

describe("turnover", () => {
  it("knows who was active on a date", () => {
    expect(activeOn({ startDate: "2026-01-05" }, null, "2026-01-05")).toBe(true);
    expect(activeOn({ startDate: "2026-01-05" }, null, "2026-01-04")).toBe(false);
    expect(activeOn({ startDate: "2026-01-05" }, "2026-06-01", "2026-05-31")).toBe(true);
    expect(activeOn({ startDate: "2026-01-05" }, "2026-06-01", "2026-06-01")).toBe(false);
  });
  it("computes the rate on the average headcount", () => {
    expect(turnoverRate(3, 20, 22)).toBe(14.3);
    expect(turnoverRate(0, 0, 0)).toBe(0);
  });
});

describe("dashboard indicators", () => {
  it("counts the overlapping calendar days", () => {
    expect(overlapDays("2026-11-28", "2026-12-03", "2026-12-01", "2026-12-08")).toBe(3);
    expect(overlapDays("2026-12-01", "2026-12-31", "2026-12-01", "2026-12-08")).toBe(8);
    expect(overlapDays("2026-10-01", "2026-10-05", "2026-12-01", "2026-12-08")).toBe(0);
  });
  it("medical absenteeism over the staff's calendar days", () => {
    expect(absenteeismRate(8, 10, 8)).toBe(10);
    expect(absenteeismRate(3, 0, 8)).toBe(0);
  });
  it("averages years to one decimal, null without data", () => {
    expect(averageYears(["2020-12-08", "2024-12-08"], "2026-12-08")).toBe(4);
    expect(averageYears([], "2026-12-08")).toBeNull();
  });
});
