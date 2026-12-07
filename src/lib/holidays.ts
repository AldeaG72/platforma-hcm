// Romanian legal holidays — Codul muncii, art. 139 alin. (1).
// Computed locally (no external service). Each company can add or remove days
// through holiday overrides (SPEC §4: "corecție manuală pe firmă").
import { addDays, isoDate, type IsoDate } from "./dates";

export type Holiday = { date: IsoDate; name: string };

/**
 * Orthodox Easter Sunday (Gregorian calendar date).
 * Meeus' Julian algorithm + 13 days (Julian → Gregorian offset, valid 1900–2099).
 */
export function orthodoxEaster(year: number): IsoDate {
  if (year < 1900 || year > 2099) throw new Error("Year outside supported range 1900–2099");
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  return addDays(isoDate(year, month, day), 13);
}

type Rule = { name: string; since?: number; date: (year: number, easter: IsoDate) => IsoDate };

const RULES: Rule[] = [
  { name: "Anul Nou", date: (y) => isoDate(y, 1, 1) },
  { name: "A doua zi de Anul Nou", date: (y) => isoDate(y, 1, 2) },
  { name: "Botezul Domnului – Boboteaza", since: 2024, date: (y) => isoDate(y, 1, 6) },
  { name: "Soborul Sfântului Proroc Ioan Botezătorul", since: 2024, date: (y) => isoDate(y, 1, 7) },
  { name: "Ziua Unirii Principatelor Române", date: (y) => isoDate(y, 1, 24) },
  { name: "Vinerea Mare", since: 2018, date: (_y, easter) => addDays(easter, -2) },
  { name: "Paștele", date: (_y, easter) => easter },
  { name: "A doua zi de Paște", date: (_y, easter) => addDays(easter, 1) },
  { name: "Ziua Muncii", date: (y) => isoDate(y, 5, 1) },
  { name: "Ziua Copilului", since: 2017, date: (y) => isoDate(y, 6, 1) },
  { name: "Rusaliile", date: (_y, easter) => addDays(easter, 49) },
  { name: "A doua zi de Rusalii", date: (_y, easter) => addDays(easter, 50) },
  { name: "Adormirea Maicii Domnului", date: (y) => isoDate(y, 8, 15) },
  { name: "Sfântul Apostol Andrei", date: (y) => isoDate(y, 11, 30) },
  { name: "Ziua Națională a României", date: (y) => isoDate(y, 12, 1) },
  { name: "Crăciunul", date: (y) => isoDate(y, 12, 25) },
  { name: "A doua zi de Crăciun", date: (y) => isoDate(y, 12, 26) },
];

/** Legal holidays of a year, sorted; days that coincide are merged into one entry. */
export function legalHolidays(year: number): Holiday[] {
  const easter = orthodoxEaster(year);
  const byDate = new Map<IsoDate, string[]>();
  for (const rule of RULES) {
    if (rule.since && year < rule.since) continue;
    const date = rule.date(year, easter);
    byDate.set(date, [...(byDate.get(date) ?? []), rule.name]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, names]) => ({ date, name: names.join(" / ") }));
}

export type HolidayOverride = { date: IsoDate; kind: "added" | "removed"; name: string };

export type CompanyHoliday = Holiday & { source: "legal" | "company" };

/** The legal calendar with a company's corrections applied. */
export function companyHolidays(year: number, overrides: HolidayOverride[]): CompanyHoliday[] {
  const inYear = overrides.filter((o) => o.date.startsWith(`${year}-`));
  const removed = new Set(inYear.filter((o) => o.kind === "removed").map((o) => o.date));
  const result: CompanyHoliday[] = legalHolidays(year)
    .filter((h) => !removed.has(h.date))
    .map((h) => ({ ...h, source: "legal" }));
  const present = new Set(result.map((h) => h.date));
  for (const o of inYear) {
    if (o.kind === "added" && !present.has(o.date)) {
      result.push({ date: o.date, name: o.name, source: "company" });
      present.add(o.date);
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

export function isLegalHoliday(date: IsoDate): boolean {
  return legalHolidays(Number(date.slice(0, 4))).some((h) => h.date === date);
}
