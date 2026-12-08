import { describe, expect, it } from "vitest";
import { celebrationText, inYear, nextOccurrence, upcomingCelebrations } from "./celebrations";

describe("celebrations", () => {
  it("moves 29 February to 28 February in other years", () => {
    expect(inYear("2000-02-29", 2027)).toBe("2027-02-28");
    expect(inYear("2000-02-29", 2028)).toBe("2028-02-29");
  });
  it("finds the next occurrence, today included", () => {
    expect(nextOccurrence("1990-12-08", "2026-12-08")).toBe("2026-12-08");
    expect(nextOccurrence("1990-01-03", "2026-12-08")).toBe("2027-01-03");
  });
  it("lists birthdays without year and work anniversaries from the first year, soonest first", () => {
    const list = upcomingCelebrations(
      [
        { personId: "a", name: "Ana", birthDate: "1990-12-20", firstStart: "2026-03-01" },
        { personId: "b", name: "Bia", birthDate: "1985-01-15", firstStart: "2020-12-10" },
        { personId: "c", name: "Cip", birthDate: null, firstStart: "2025-12-08" },
      ],
      "2026-12-08",
      30,
    );
    expect(list).toEqual([
      { personId: "c", name: "Cip", kind: "work", date: "2026-12-08", years: 1 },
      { personId: "b", name: "Bia", kind: "work", date: "2026-12-10", years: 6 },
      { personId: "a", name: "Ana", kind: "birthday", date: "2026-12-20" },
    ]);
    expect(list.map(celebrationText)).toEqual(["1 an în firmă", "6 ani în firmă", "Zi de naștere"]);
  });
});
