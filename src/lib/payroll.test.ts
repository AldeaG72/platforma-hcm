import { describe, expect, it } from "vitest";
import { makeRoIban } from "./validation/iban";
import {
  ageInDays,
  bankExporter,
  checkPayments,
  checkStatement,
  fileKey,
  matchFile,
  nextRequestStatus,
  parseAmount,
  STATEMENT_EXAMPLE,
  type ContractInMonth,
  type StatementRow,
} from "./payroll";

const contracts: ContractInMonth[] = [
  { id: "c1", employeeNo: "0531", cnp: "1900101400011", name: "Ionescu Ana", baseSalary: 5000 },
  { id: "c2", employeeNo: "0532", cnp: "2900101400012", name: "Popa Dan", baseSalary: 6000 },
];

const row = (n: number, employeeNo: string, over: Partial<StatementRow["values"]> = {}, cnp = ""): StatementRow => ({ row: n, cnp, employeeNo, name: "x", month: "2026-11", values: { ...STATEMENT_EXAMPLE, ...over } });

describe("parseAmount", () => {
  it("reads numbers and Romanian formatting", () => {
    expect(parseAmount(1234.5)).toBe(1234.5);
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("1234.56")).toBe(1234.56);
    expect(parseAmount(" 500 lei")).toBe(500);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount(null)).toBeNull();
    expect(parseAmount("abc")).toBe("invalid");
    expect(parseAmount({ result: 12 })).toBe(12);
  });
});

describe("checkStatement", () => {
  it("accepts a correct statement and flags only real differences", () => {
    const r = checkStatement([row(2, "0531"), row(3, "532", { baseSalary: 6000, gross: 6000, cas: 1500, cass: 600, incomeTax: 390, net: 3510, payable: 3510, cam: 135, totalCost: 6135 })], contracts, "2026-11");
    expect(r.errors).toEqual([]);
    expect(r.differences).toEqual([]);
    expect(r.lines.map((l) => l.contractId)).toEqual(["c1", "c2"]);
  });

  it("refuses unknown employee numbers, wrong CNP and duplicates", () => {
    const r = checkStatement([row(2, "9999"), row(3, "0531", {}, "1111111111111"), row(4, "0532"), row(5, "0532")], contracts, "2026-11");
    expect(r.errors.map((e) => e.kind)).toEqual(["identity", "identity", "duplicate"]);
    expect(r.errors[0].message).toContain("9999");
  });

  it("refuses rows of another month", () => {
    const r = checkStatement([{ ...row(2, "0531"), month: "2026-10" }], contracts, "2026-11");
    expect(r.errors[0].kind).toBe("month");
  });

  it("matches by CNP when the employee number is empty", () => {
    const r = checkStatement([row(2, "", {}, "1900101400011")], contracts, "2026-11");
    expect(r.lines[0].contractId).toBe("c1");
  });

  it("lists missing employees, sums that do not hold and base salary differences", () => {
    const r = checkStatement([row(2, "0531", { net: 3000, baseSalary: 4800 })], contracts, "2026-11");
    expect(r.errors).toEqual([]);
    const kinds = r.differences.map((d) => d.kind);
    expect(kinds).toContain("missing");
    expect(kinds).toContain("salary");
    expect(kinds.filter((k) => k === "sum")).toHaveLength(2); // net and payable
  });

  it("tolerates rounding of up to 1 leu", () => {
    const r = checkStatement([row(2, "0531", { net: 2925.8, payable: 2925.8 }), row(3, "0532", { baseSalary: 6000, gross: 6000, cas: 1500, cass: 600, incomeTax: 390, net: 3510, payable: 3510, cam: 135, totalCost: 6135 })], contracts, "2026-11");
    expect(r.differences).toEqual([]);
  });
});

describe("matching files by employee number", () => {
  it("reads the employee number or the CNP from the file name", () => {
    expect(fileKey("0531.pdf")).toEqual({ employeeNo: "0531", cnp: null });
    expect(fileKey("fluturasi/0531_Ionescu.pdf")).toEqual({ employeeNo: "0531", cnp: null });
    expect(fileKey("1900101400011 - adeverinta.pdf")).toEqual({ employeeNo: null, cnp: "1900101400011" });
    expect(fileKey("_x.pdf")).toEqual({ employeeNo: null, cnp: null });
  });

  it("matches exactly, then numerically, and leaves the rest unmatched", () => {
    expect(matchFile("0531.pdf", contracts)).toBe("c1");
    expect(matchFile("532.pdf", contracts)).toBe("c2");
    expect(matchFile("0777.pdf", contracts)).toBeNull();
    expect(matchFile("1900101400011.pdf", contracts)).toBe("c1");
    expect(matchFile("Ionescu.pdf", contracts)).toBeNull();
  });
});

describe("document request route", () => {
  it("HR-only: validate → sign → done", () => {
    expect(nextRequestStatus("hr_only", "new", "validate", "hr")).toBe("to_sign");
    expect(nextRequestStatus("hr_only", "to_sign", "finalize", "hr")).toBe("done");
    expect(nextRequestStatus("hr_only", "new", "provider_upload", "provider")).toBeNull();
  });

  it("outsourcing: provider uploads, HR returns or accepts", () => {
    expect(nextRequestStatus("outsourcing", "new", "validate", "hr")).toBe("at_provider");
    expect(nextRequestStatus("outsourcing", "at_provider", "provider_upload", "provider")).toBe("to_check");
    expect(nextRequestStatus("outsourcing", "to_check", "return", "hr")).toBe("at_provider");
    expect(nextRequestStatus("outsourcing", "to_check", "accept", "hr")).toBe("to_sign");
    expect(nextRequestStatus("outsourcing", "to_sign", "finalize", "hr")).toBe("done");
  });

  it("the employee may cancel only before it goes further", () => {
    expect(nextRequestStatus("outsourcing", "new", "cancel", "employee")).toBe("cancelled");
    expect(nextRequestStatus("outsourcing", "at_provider", "cancel", "employee")).toBeNull();
    expect(nextRequestStatus("hr_only", "new", "validate", "employee")).toBeNull();
  });

  it("age in whole days", () => {
    expect(ageInDays(new Date("2026-12-01T10:00:00Z"), new Date("2026-12-04T09:00:00Z"))).toBe(2);
  });
});

describe("bank file", () => {
  const iban = makeRoIban("BTRL", "0000000000000001");
  it("keeps valid lines and lists missing or invalid IBANs", () => {
    const r = checkPayments([
      { name: "Ionescu Ană", iban, amount: 2925.004, employeeNo: "0531" },
      { name: "Popa Dan", iban: null, amount: 3000, employeeNo: "0532" },
      { name: "Fără Rest", iban, amount: 0, employeeNo: "0533" },
      { name: "Greșit", iban: "RO00XXXX", amount: 10, employeeNo: "0534" },
    ]);
    expect(r.ok).toHaveLength(1);
    expect(r.total).toBe(2925);
    expect(r.problems.map((p) => p.employeeNo)).toEqual(["0532", "0533", "0534"]);
  });

  it("generic CSV without diacritics", () => {
    const f = bankExporter("generic_csv")!.build([{ name: "Ionescu Ană", iban, amount: 2925, employeeNo: "0531" }], { companyName: "X", month: "2026-11", details: "Salariu noiembrie 2026" });
    const text = f.bytes.toString("utf8");
    expect(text).toContain(`Ionescu Ana;${iban};2925.00;Salariu noiembrie 2026`);
    expect(f.fileName).toBe("Plata_salarii_2026-11.csv");
  });
});
