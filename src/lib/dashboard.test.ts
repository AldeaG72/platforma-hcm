import { describe, expect, it } from "vitest";
import { foldOther, layoutFromForm, monthEnd, normalizeLayout, periodRange, profileGaps } from "./dashboard";
import { shiftMonthKey as shiftMonth } from "./timesheet";

describe("dashboard layout", () => {
  it("keeps known widgets once, in order, with an allowed chart", () => {
    const l = normalizeLayout({
      period: "last12",
      widgets: [{ key: "by_department", chart: "pie" }, { key: "nope" }, { key: "by_department", chart: "bar" }, { key: "headcount", chart: "pie" }, { key: "hires_exits", chart: "pie" }],
    });
    expect(l).toEqual({ period: "last12", widgets: [{ key: "by_department", chart: "pie" }, { key: "headcount" }, { key: "hires_exits", chart: "bar" }] });
    expect(normalizeLayout(null)).toEqual({ period: "year", widgets: [] });
    expect(normalizeLayout({ period: "decade" }).period).toBe("year");
  });

  it("reads the customize form: checked widgets sorted by position", () => {
    const f = new Map<string, string>([
      ["on_alerts", "on"],
      ["pos_alerts", "2"],
      ["on_age", "on"],
      ["pos_age", "1"],
      ["chart_age", "pie"],
      ["pos_headcount", "0"],
      ["period", "month"],
    ]);
    expect(layoutFromForm({ get: (k) => f.get(k) ?? null })).toEqual({ period: "month", widgets: [{ key: "age", chart: "pie" }, { key: "alerts" }] });
  });
});

describe("periods", () => {
  it("shifts months and finds month ends", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(monthEnd("2028-02")).toBe("2028-02-29");
  });
  it("gives the dates and the chart months of each period", () => {
    expect(periodRange("year", "2026-03-10")).toEqual({ from: "2026-01-01", to: "2026-03-10", months: ["2026-01", "2026-02", "2026-03"] });
    const m = periodRange("month", "2026-03-10");
    expect([m.from, m.months.length, m.months[0]]).toEqual(["2026-03-01", 6, "2025-10"]);
    const l = periodRange("last12", "2026-03-10");
    expect([l.from, l.months.length]).toEqual(["2025-04-01", 12]);
  });
});

describe("pie slices", () => {
  it("folds small slices into Altele", () => {
    const rows = "abcdefghi".split("").map((label, i) => ({ label, value: 10 - i }));
    const f = foldOther(rows, 5);
    expect(f.map((r) => r.label)).toEqual(["a", "b", "c", "d", "Altele"]);
    expect(f[4].value).toBe(6 + 5 + 4 + 3 + 2);
  });
});

describe("profile gaps", () => {
  const full = {
    person: { cnp: "2920202000000", idSeries: "SB", idNumber: "123456", domicileAddress: "Sibiu", iban: "RO49AAAA1B31007593840000", emergencyContactPhone: "0700000000" },
    contract: { workScheduleId: "s", departmentId: "d", managerPersonId: "m", corCode: "432102" },
  };
  it("finds nothing on a complete profile", () => {
    expect(profileGaps(full)).toEqual([]);
  });
  it("lists the missing fields in a fixed order, treating blanks as missing", () => {
    const r = { person: { ...full.person, iban: "  ", idNumber: null }, contract: { ...full.contract, managerPersonId: null, corCode: "" } };
    expect(profileGaps(r)).toEqual(["act de identitate", "IBAN", "manager", "cod COR"]);
  });
});
