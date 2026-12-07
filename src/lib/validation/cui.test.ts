import { describe, expect, it } from "vitest";
import { isValidCui, withCuiControlDigit } from "./cui";

describe("isValidCui", () => {
  it.each(["18547290", "RO18547290", "ro 18547290", "14399840"])("accepts %s", (cui) => {
    expect(isValidCui(cui)).toBe(true);
  });
  it.each(["18547291", "1", "RO", "ABC12345", "12345678901"])("rejects %s", (cui) => {
    expect(isValidCui(cui)).toBe(false);
  });
  it("generated codes are valid", () => {
    for (const body of ["1234567", "40000001", "999"]) expect(isValidCui(withCuiControlDigit(body))).toBe(true);
  });
});
