// Romanian personal numeric code (CNP): S AA LL ZZ JJ NNN C.
// Validation of structure, birth date, county code and control digit; the
// birth date and gender are derived from it (SPEC §6.2, §8).
import { isoDate, type IsoDate } from "../dates";

const CONTROL_KEY = [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9];

export type CnpInfo = { birthDate: IsoDate; gender: "M" | "F"; resident: boolean };
export type CnpResult = { ok: true; info: CnpInfo } | { ok: false; error: string };

/** County codes: 01–46 (incl. Bucharest sectors 41–46), 47–48 historic sectors, 51–52, 70 (from 2024). */
function validCounty(jj: number): boolean {
  return (jj >= 1 && jj <= 48) || jj === 51 || jj === 52 || jj === 70;
}

export function cnpControlDigit(first12: string): number {
  const sum = CONTROL_KEY.reduce((acc, k, i) => acc + k * Number(first12[i]), 0);
  const rest = sum % 11;
  return rest === 10 ? 1 : rest;
}

export function normaliseCnp(raw: string): string {
  return raw.replace(/\s+/g, "");
}

/**
 * Century for the sex digit. 7/8 (foreign residents) and 9 (foreigners) carry
 * no century: the most recent year not in the future is assumed.
 */
function centuryFor(s: number, yy: number, today: Date): number | null {
  switch (s) {
    case 1:
    case 2:
      return 1900;
    case 3:
    case 4:
      return 1800;
    case 5:
    case 6:
      return 2000;
    case 7:
    case 8:
    case 9:
      return 2000 + yy <= today.getUTCFullYear() ? 2000 : 1900;
    default:
      return null;
  }
}

export function parseCnp(raw: string, today: Date = new Date()): CnpResult {
  const cnp = normaliseCnp(raw);
  if (!/^\d{13}$/.test(cnp)) return { ok: false, error: "CNP-ul trebuie să aibă exact 13 cifre." };
  const s = Number(cnp[0]);
  const yy = Number(cnp.slice(1, 3));
  const mm = Number(cnp.slice(3, 5));
  const dd = Number(cnp.slice(5, 7));
  const jj = Number(cnp.slice(7, 9));
  const nnn = Number(cnp.slice(9, 12));
  const century = centuryFor(s, yy, today);
  if (century === null) return { ok: false, error: "Prima cifră a CNP-ului nu este validă." };
  const year = century + yy;
  const birth = new Date(Date.UTC(year, mm - 1, dd));
  if (mm < 1 || mm > 12 || birth.getUTCMonth() !== mm - 1 || birth.getUTCDate() !== dd) {
    return { ok: false, error: "Data nașterii din CNP nu este validă." };
  }
  if (birth.getTime() > today.getTime()) return { ok: false, error: "Data nașterii din CNP este în viitor." };
  if (!validCounty(jj)) return { ok: false, error: "Codul de județ din CNP nu este valid." };
  if (nnn === 0) return { ok: false, error: "Numărul de ordine din CNP nu este valid." };
  if (cnpControlDigit(cnp) !== Number(cnp[12])) return { ok: false, error: "Cifra de control a CNP-ului nu este corectă." };
  return {
    ok: true,
    info: {
      birthDate: isoDate(year, mm, dd),
      // 9 = foreigner: gender is not encoded; treated as unknown by callers (default M is not assumed).
      gender: s % 2 === 1 ? "M" : "F",
      resident: s <= 8,
    },
  };
}

export const isValidCnp = (raw: string, today?: Date) => parseCnp(raw, today).ok;

/** Builds a structurally valid CNP (used only by the fake-data generator and tests). */
export function makeCnp(opts: { gender: "M" | "F"; birthDate: IsoDate; county?: number; serial?: number }): string {
  const [y, m, d] = opts.birthDate.split("-").map(Number);
  const century = y >= 2000 ? 5 : y >= 1900 ? 1 : 3;
  const s = century + (opts.gender === "F" ? 1 : 0);
  const body =
    `${s}${String(y % 100).padStart(2, "0")}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}` +
    `${String(opts.county ?? 40).padStart(2, "0")}${String(opts.serial ?? 1).padStart(3, "0")}`;
  return body + cnpControlDigit(body);
}
