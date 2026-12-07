import { describe, expect, it } from "vitest";
import { buildTree, createsCycle, subordinatesOf } from "./hierarchy";
import { probationEndDate, probationRule } from "./probation";
import { makeCnp, parseCnp } from "./validation/cnp";
import { makeRoIban, parseIban } from "./validation/iban";
import { addMonths, countWorkingDays, holidayChecker, nthWorkingDay } from "./working-days";

const TODAY = new Date("2026-12-07T12:00:00Z");

describe("CNP", () => {
  it("accepts a valid CNP and extracts birth date and gender", () => {
    // 1 85 03 15 40 001 + control digit
    const cnp = makeCnp({ gender: "M", birthDate: "1985-03-15", county: 40, serial: 1 });
    expect(cnp).toHaveLength(13);
    const r = parseCnp(cnp, TODAY);
    expect(r).toEqual({ ok: true, info: { birthDate: "1985-03-15", gender: "M", resident: true } });
  });

  it("handles women and the 2000s century", () => {
    const r = parseCnp(makeCnp({ gender: "F", birthDate: "2003-11-30", county: 12 }), TODAY);
    expect(r.ok && r.info).toMatchObject({ birthDate: "2003-11-30", gender: "F" });
  });

  it("knows the official example digit sequence", () => {
    // control key 279146358279 applied to 1960229410015 → digit 5 (checked by hand)
    expect(parseCnp("1960229410015", TODAY).ok).toBe(true);
  });

  it("rejects a wrong control digit", () => {
    const cnp = makeCnp({ gender: "M", birthDate: "1990-01-01" });
    const wrong = cnp.slice(0, 12) + ((Number(cnp[12]) + 1) % 10);
    expect(parseCnp(wrong, TODAY)).toEqual({ ok: false, error: "Cifra de control a CNP-ului nu este corectă." });
  });

  it("rejects bad structure, impossible dates, bad county and future births", () => {
    expect(parseCnp("12345", TODAY).ok).toBe(false);
    expect(parseCnp("0850315400011", TODAY)).toMatchObject({ error: "Prima cifră a CNP-ului nu este validă." });
    expect(parseCnp("1850230400011", TODAY)).toMatchObject({ error: "Data nașterii din CNP nu este validă." });
    expect(parseCnp("1850315600011", TODAY)).toMatchObject({ error: "Codul de județ din CNP nu este valid." });
    const future = makeCnp({ gender: "F", birthDate: "2026-12-20" });
    expect(parseCnp(future, TODAY)).toMatchObject({ error: "Data nașterii din CNP este în viitor." });
  });

  it("accepts spaces and county code 70", () => {
    const cnp = makeCnp({ gender: "F", birthDate: "1999-07-04", county: 70 });
    expect(parseCnp(`${cnp.slice(0, 7)} ${cnp.slice(7)}`, TODAY).ok).toBe(true);
  });
});

describe("IBAN", () => {
  it("accepts a valid Romanian IBAN and reads the bank code", () => {
    const iban = makeRoIban("BTRL", "1234567890");
    expect(parseIban(iban)).toEqual({ ok: true, iban, bankCode: "BTRL" });
    expect(parseIban(iban.toLowerCase().replace(/(.{4})/g, "$1 ")).ok).toBe(true);
  });

  it("rejects a wrong checksum or length", () => {
    const iban = makeRoIban("RNCB", "42");
    const tampered = iban.slice(0, -1) + (iban.endsWith("1") ? "2" : "1");
    expect(parseIban(tampered).ok).toBe(false);
    expect(parseIban("RO49AAAA1B31007593840000").ok).toBe(true); // published example
    expect(parseIban("RO49AAAA1B3100759384000").ok).toBe(false);
  });
});

describe("working days", () => {
  const isHoliday = holidayChecker();
  it("skips weekends and legal holidays", () => {
    // 2026-11-30 (Mon, Sf. Andrei) and 2026-12-01 (Tue, Ziua Națională) are holidays.
    expect(nthWorkingDay("2026-11-27", 1, isHoliday)).toBe("2026-11-27");
    expect(nthWorkingDay("2026-11-27", 2, isHoliday)).toBe("2026-12-02");
    expect(countWorkingDays("2026-11-23", "2026-12-04", isHoliday)).toBe(8);
  });

  it("applies company overrides", () => {
    const withDayOff = holidayChecker([{ date: "2026-12-24", kind: "added", name: "Ajun" }]);
    expect(countWorkingDays("2026-12-21", "2026-12-24", withDayOff)).toBe(3);
  });

  it("adds months clamping to the end of the month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-03-15", 3)).toBe("2026-06-15");
  });
});

describe("probation period", () => {
  const isHoliday = holidayChecker();
  it("indefinite contracts: 90 / 120 calendar days", () => {
    expect(probationRule({ durationType: "indefinite", functionType: "execution", startDate: "2027-01-04" })).toMatchObject({ maxDays: 90, unit: "calendar" });
    expect(probationRule({ durationType: "indefinite", functionType: "management", startDate: "2027-01-04" })).toMatchObject({ maxDays: 120, unit: "calendar" });
    expect(probationEndDate("2027-01-04", 90, "calendar", isHoliday)).toBe("2027-04-03");
  });

  it("fixed-term contracts: thresholds by duration", () => {
    const rule = (endDate: string, functionType: "execution" | "management" = "execution") =>
      probationRule({ durationType: "fixed", functionType, startDate: "2027-01-01", endDate }).maxDays;
    expect(rule("2027-03-31")).toBe(5); // exactly 3 months
    expect(rule("2027-04-01")).toBe(15);
    expect(rule("2027-06-30")).toBe(15); // exactly 6 months
    expect(rule("2027-07-01")).toBe(30);
    expect(rule("2027-12-31", "management")).toBe(45);
    expect(rule("2027-03-31", "management")).toBe(5); // assumption: execution thresholds ≤ 6 months
  });

  it("working-day probation skips weekends and holidays", () => {
    // Start Monday 2027-01-04; 6 and 7 January are holidays.
    expect(probationEndDate("2027-01-04", 5, "working", isHoliday)).toBe("2027-01-12"); // 4,5,8,11,12 January
    expect(probationEndDate("2027-01-04", 0, "working", isHoliday)).toBeNull();
  });

  it("requires an end date for fixed-term contracts", () => {
    expect(() => probationRule({ durationType: "fixed", functionType: "execution", startDate: "2027-01-01" })).toThrow();
  });
});

describe("reporting lines", () => {
  const edges = [
    { personId: "b", managerPersonId: "a" },
    { personId: "c", managerPersonId: "b" },
    { personId: "d", managerPersonId: "b" },
    { personId: "e", managerPersonId: null },
    { personId: "d", managerPersonId: "e" }, // second contract, other manager
  ];

  it("finds subordinates recursively", () => {
    expect([...subordinatesOf(edges, "a")].sort()).toEqual(["b", "c", "d"]);
    expect([...subordinatesOf(edges, "e")]).toEqual(["d"]);
    expect(subordinatesOf(edges, "c").size).toBe(0);
  });

  it("prevents cycles", () => {
    expect(createsCycle(edges, "a", "c")).toBe(true); // c is under a
    expect(createsCycle(edges, "a", "a")).toBe(true);
    expect(createsCycle(edges, "a", "e")).toBe(false);
    expect(createsCycle(edges, "c", "d")).toBe(false);
    expect(createsCycle(edges, "e", "d")).toBe(true);
  });

  it("builds an org-chart tree with branch counts", () => {
    const items = [
      { personId: "a", managerPersonId: null, name: "A" },
      { personId: "b", managerPersonId: "a", name: "B" },
      { personId: "c", managerPersonId: "b", name: "C" },
      { personId: "x", managerPersonId: "missing", name: "X" },
    ];
    const tree = buildTree(items, (p, q) => p.name.localeCompare(q.name));
    expect(tree.map((n) => n.name)).toEqual(["A", "X"]);
    expect(tree[0].total).toBe(2);
    expect(tree[0].children[0].children[0].name).toBe("C");
  });
});
