import { parseIso, type IsoDate } from "./dates";

/** Excel reports (SPEC §6.17). */
export type ReportKey = "active_register" | "turnover" | "leave" | "timesheet" | "demographics" | "expiries" | "history" | "requests" | "acknowledgements";

export type ReportParamKind = "date" | "period" | "year" | "month" | "horizon" | "none";

export const REPORTS: { key: ReportKey; title: string; description: string; params: ReportParamKind }[] = [
  { key: "active_register", title: "Registrul angajaților activi", description: "La o dată aleasă: departament, funcție, cod COR, manager, centru de cost, punct de lucru, data angajării.", params: "date" },
  { key: "turnover", title: "Fluctuația de personal", description: "Intrări și ieșiri în perioadă, voluntare vs. inițiate de angajator, pe departamente și pe vechime.", params: "period" },
  { key: "leave", title: "Absenteism și concedii", description: "CO cuvenit, efectuat și rămas (pentru provizionul de final de an), zile de CM, CFP și absențe nemotivate.", params: "year" },
  { key: "timesheet", title: "Pontaj și ore suplimentare", description: "Ore lucrate, de noapte, în weekend și sărbători, ore suplimentare compensate și plătite.", params: "month" },
  { key: "demographics", title: "Demografie", description: "Grupe de vârstă, gen, nivel de educație, vechime în firmă.", params: "date" },
  { key: "expiries", title: "Expirări", description: "Contracte determinate, perioade de probă, avize și permise de muncă, fișe de aptitudine, acte de identitate.", params: "horizon" },
  { key: "history", title: "Istoric modificări de contract", description: "Toate modificările de contract din perioadă, cu valoarea veche și cea nouă și actul adițional.", params: "period" },
  { key: "requests", title: "Lista solicitărilor", description: "Solicitările de documente ale angajaților din perioadă, cu starea și termenele.", params: "period" },
  { key: "acknowledgements", title: "Confirmări de luat la cunoștință", description: "Cine a confirmat fiecare document activ, versiunea, data și timpul petrecut pe document.", params: "none" },
];

export type ReportParams = { date?: IsoDate; from?: IsoDate; to?: IsoDate; year?: number; month?: string; horizon?: number };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (v: string | null | undefined): v is IsoDate => {
  if (!v || !ISO.test(v)) return false;
  try {
    parseIso(v);
    return true;
  } catch {
    return false;
  }
};

/** Validates the report parameters from the query string; defaults when missing. */
export function parseReportParams(key: string, q: URLSearchParams, today: IsoDate): { ok: true; key: ReportKey; params: ReportParams } | { ok: false; message: string } {
  const def = REPORTS.find((r) => r.key === key);
  if (!def) return { ok: false, message: "Raport necunoscut." };
  const year = Number(today.slice(0, 4));
  switch (def.params) {
    case "date": {
      const date = q.get("date") || today;
      return validDate(date) ? { ok: true, key: def.key, params: { date } } : { ok: false, message: "Data nu este validă." };
    }
    case "period": {
      const from = q.get("from") || `${year}-01-01`;
      const to = q.get("to") || today;
      if (!validDate(from) || !validDate(to)) return { ok: false, message: "Perioada nu este validă." };
      if (from > to) return { ok: false, message: "Începutul perioadei este după sfârșit." };
      return { ok: true, key: def.key, params: { from, to } };
    }
    case "year": {
      const y = Number(q.get("year") || year);
      return Number.isInteger(y) && y >= 2000 && y <= year + 1 ? { ok: true, key: def.key, params: { year: y } } : { ok: false, message: "Anul nu este valid." };
    }
    case "month": {
      const month = q.get("month") || today.slice(0, 7);
      return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? { ok: true, key: def.key, params: { month } } : { ok: false, message: "Luna nu este validă." };
    }
    case "horizon": {
      const h = Number(q.get("horizon") || 90);
      return Number.isInteger(h) && h >= 1 && h <= 730 ? { ok: true, key: def.key, params: { horizon: h } } : { ok: false, message: "Orizontul trebuie să fie între 1 și 730 de zile." };
    }
    default:
      return { ok: true, key: def.key, params: {} };
  }
}

/** Full years between two dates (age, seniority). */
export function fullYears(from: IsoDate, to: IsoDate): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return ty - fy - (tm < fm || (tm === fm && td < fd) ? 1 : 0);
}

export const AGE_GROUPS = ["sub 25", "25–34", "35–44", "45–54", "55 și peste"] as const;
export function ageGroup(birthDate: IsoDate, on: IsoDate): (typeof AGE_GROUPS)[number] {
  const a = fullYears(birthDate, on);
  return a < 25 ? "sub 25" : a < 35 ? "25–34" : a < 45 ? "35–44" : a < 55 ? "45–54" : "55 și peste";
}

export const SENIORITY_BANDS = ["sub 1 an", "1–3 ani", "3–5 ani", "5–10 ani", "peste 10 ani"] as const;
export function seniorityBand(startDate: IsoDate, on: IsoDate): (typeof SENIORITY_BANDS)[number] {
  const y = fullYears(startDate, on);
  return y < 1 ? "sub 1 an" : y < 3 ? "1–3 ani" : y < 5 ? "3–5 ani" : y < 10 ? "5–10 ani" : "peste 10 ani";
}

/**
 * Whether a contract counts as active on a date: started and not yet ended by a
 * termination (de confirmat: the termination date is the first day without a contract).
 */
export function activeOn(c: { startDate: IsoDate }, terminationDate: IsoDate | null, on: IsoDate): boolean {
  return c.startDate <= on && (!terminationDate || terminationDate > on);
}

/** Exits / average headcount × 100, one decimal; 0 without staff. */
export function turnoverRate(exits: number, headcountStart: number, headcountEnd: number): number {
  const avg = (headcountStart + headcountEnd) / 2;
  return avg > 0 ? Math.round((exits / avg) * 1000) / 10 : 0;
}

/** Calendar days of [start, end] that fall inside [from, to] (0 when apart). */
export function overlapDays(start: IsoDate, end: IsoDate, from: IsoDate, to: IsoDate): number {
  const a = start > from ? start : from;
  const b = end < to ? end : to;
  if (a > b) return 0;
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * Medical absenteeism: calendar days of approved medical leave in the period over
 * the calendar days the staff could have worked (headcount × days), in %, one
 * decimal (de confirmat: today's headcount stands for the period's).
 */
export function absenteeismRate(sickDays: number, headcount: number, periodDays: number): number {
  const base = headcount * periodDays;
  return base > 0 ? Math.round((sickDays / base) * 1000) / 10 : 0;
}

/** Average of full years from each date to `on`, one decimal; null without dates. */
export function averageYears(dates: IsoDate[], on: IsoDate): number | null {
  if (!dates.length) return null;
  const days = dates.reduce((n, d) => n + (Date.parse(`${on}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86_400_000, 0);
  return Math.round((days / dates.length / 365.25) * 10) / 10;
}
