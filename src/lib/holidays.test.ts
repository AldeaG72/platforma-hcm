import { describe, expect, it } from "vitest";
import { companyHolidays, isLegalHoliday, legalHolidays, orthodoxEaster } from "./holidays";

describe("orthodoxEaster", () => {
  it.each([
    [2018, "2018-04-08"],
    [2020, "2020-04-19"],
    [2023, "2023-04-16"],
    [2024, "2024-05-05"],
    [2025, "2025-04-20"],
    [2026, "2026-04-12"],
    [2027, "2027-05-02"],
    [2028, "2028-04-16"],
    [2030, "2030-04-28"],
  ])("%i → %s", (year, expected) => {
    expect(orthodoxEaster(year)).toBe(expected);
  });

  it("rejects years outside the supported range", () => {
    expect(() => orthodoxEaster(2100)).toThrow();
  });
});

describe("legalHolidays", () => {
  it("2026 has the full list from Codul muncii art. 139", () => {
    expect(legalHolidays(2026).map((h) => h.date)).toEqual([
      "2026-01-01",
      "2026-01-02",
      "2026-01-06",
      "2026-01-07",
      "2026-01-24",
      "2026-04-10", // Vinerea Mare
      "2026-04-12", // Paște
      "2026-04-13",
      "2026-05-01",
      "2026-05-31", // Rusalii
      "2026-06-01", // Ziua Copilului + a doua zi de Rusalii
      "2026-08-15",
      "2026-11-30",
      "2026-12-01",
      "2026-12-25",
      "2026-12-26",
    ]);
  });

  it("merges holidays that fall on the same day", () => {
    const june1 = legalHolidays(2026).find((h) => h.date === "2026-06-01");
    expect(june1?.name).toBe("Ziua Copilului / A doua zi de Rusalii");
  });

  it("2027: Easter in May, Rusalii in June", () => {
    const dates = legalHolidays(2027).map((h) => h.date);
    expect(dates).toContain("2027-04-30"); // Vinerea Mare
    expect(dates).toContain("2027-05-03"); // a doua zi de Paște
    expect(dates).toContain("2027-06-20"); // Rusalii
    expect(dates).toContain("2027-06-21");
    expect(dates).toHaveLength(17);
  });

  it("Boboteaza and Sf. Ioan are holidays only from 2024", () => {
    expect(isLegalHoliday("2023-01-06")).toBe(false);
    expect(isLegalHoliday("2024-01-06")).toBe(true);
    expect(isLegalHoliday("2024-01-07")).toBe(true);
  });

  it("a normal working day is not a holiday", () => {
    expect(isLegalHoliday("2026-12-07")).toBe(false);
  });
});

describe("companyHolidays", () => {
  it("applies company additions and removals", () => {
    const list = companyHolidays(2026, [
      { date: "2026-12-24", kind: "added", name: "Ajun de Crăciun (decizie internă)" },
      { date: "2026-01-02", kind: "removed", name: "—" },
      { date: "2027-01-05", kind: "added", name: "Alt an" },
    ]);
    const dates = list.map((h) => h.date);
    expect(dates).toContain("2026-12-24");
    expect(dates).not.toContain("2026-01-02");
    expect(dates).not.toContain("2027-01-05");
    expect(list.find((h) => h.date === "2026-12-24")?.source).toBe("company");
    expect(list.find((h) => h.date === "2026-12-25")?.source).toBe("legal");
  });

  it("ignores an addition on a day that is already a legal holiday", () => {
    const list = companyHolidays(2026, [{ date: "2026-12-25", kind: "added", name: "Dublură" }]);
    expect(list.filter((h) => h.date === "2026-12-25")).toHaveLength(1);
  });
});
