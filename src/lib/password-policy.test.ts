import { describe, expect, it } from "vitest";
import { checkPassword } from "./password-policy";

describe("checkPassword", () => {
  it("accepts a reasonable password", () => {
    expect(checkPassword("Concediu2026!", "ana@firma.ro")).toEqual([]);
  });
  it("accepts Romanian letters", () => {
    expect(checkPassword("ștrumfițe123", "ana@firma.ro")).toEqual([]);
  });
  it("rejects short passwords", () => {
    expect(checkPassword("abc123", null)).toContain("Parola trebuie să aibă cel puțin 10 caractere.");
  });
  it("requires a digit and a letter", () => {
    expect(checkPassword("abcdefghijk")).toContain("Parola trebuie să conțină cel puțin o cifră.");
    expect(checkPassword("12345678901")).toContain("Parola trebuie să conțină cel puțin o literă.");
  });
  it("rejects passwords containing the email name", () => {
    expect(checkPassword("popescu.ion2026", "popescu.ion@firma.ro")).toContain("Parola nu poate conține adresa de email.");
  });
  it("rejects a repeated character", () => {
    expect(checkPassword("aaaaaaaaaaaa")).toContain("Parola nu poate fi un singur caracter repetat.");
  });
});
