// Calendar-date helpers working on ISO strings ("YYYY-MM-DD") in UTC, so that
// results never depend on the server's time zone.

export type IsoDate = string;

export function isoDate(year: number, month: number, day: number): IsoDate {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

export function parseIso(date: IsoDate): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Invalid date: ${date}`);
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) throw new Error(`Invalid date: ${date}`);
  return d;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = parseIso(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(date: IsoDate): number {
  return parseIso(date).getUTCDay();
}

/** "2026-12-07" → "07.12.2026" (Romanian display format). */
export function formatRo(date: IsoDate): string {
  const [y, m, d] = date.split("-");
  return `${d}.${m}.${y}`;
}

const WEEKDAYS_RO = ["duminică", "luni", "marți", "miercuri", "joi", "vineri", "sâmbătă"];

export function weekdayRo(date: IsoDate): string {
  return WEEKDAYS_RO[weekday(date)];
}
