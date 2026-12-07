import { describe, expect, it } from "vitest";
import { diffFields } from "./audit";

describe("diffFields", () => {
  it("lists only changed fields, old → new", () => {
    expect(diffFields({ name: "Alfa", cui: "RO1", city: "Cluj" }, { name: "Alfa SRL", cui: "RO1", city: "Cluj" })).toEqual({
      name: { old: "Alfa", new: "Alfa SRL" },
    });
  });
  it("treats empty string and missing as the same (no change)", () => {
    expect(diffFields({ director: "" }, { director: null })).toEqual({});
  });
  it("records creation (no previous version)", () => {
    expect(diffFields(null, { name: "Vânzări" })).toEqual({ name: { old: null, new: "Vânzări" } });
  });
  it("restricts to the given fields", () => {
    expect(diffFields({ a: 1, b: 2 }, { a: 2, b: 3 }, ["a"])).toEqual({ a: { old: 1, new: 2 } });
  });
});
