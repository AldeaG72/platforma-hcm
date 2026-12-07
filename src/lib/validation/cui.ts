// Romanian fiscal code (CUI / CIF) validation: 2–10 digits, the last one being a
// control digit computed with the key 753217532. An optional "RO" prefix (VAT
// payers) is accepted.

const KEY = [7, 5, 3, 2, 1, 7, 5, 3, 2];

export function normaliseCui(input: string): string {
  return input.toUpperCase().replace(/\s+/g, "");
}

export function isValidCui(input: string): boolean {
  const value = normaliseCui(input).replace(/^RO/, "");
  if (!/^\d{2,10}$/.test(value)) return false;
  const digits = value.slice(0, -1).padStart(9, "0").split("").map(Number);
  const control = Number(value.at(-1));
  const sum = digits.reduce((acc, d, i) => acc + d * KEY[i], 0);
  let expected = (sum * 10) % 11;
  if (expected === 10) expected = 0;
  return expected === control;
}

/** Builds a valid CUI from a body of digits (used by the test-data generator). */
export function withCuiControlDigit(body: string): string {
  const digits = body.padStart(9, "0").split("").map(Number);
  const sum = digits.reduce((acc, d, i) => acc + d * KEY[i], 0);
  let control = (sum * 10) % 11;
  if (control === 10) control = 0;
  return `${body}${control}`;
}
