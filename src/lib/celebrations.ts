import { addDays, type IsoDate } from "./dates";

/** Birthdays and work anniversaries shown to colleagues, only with the person's consent. */
export type CelebrationInput = { personId: string; name: string; birthDate: IsoDate | null; firstStart: IsoDate | null };
export type Celebration = { personId: string; name: string; kind: "birthday" | "work"; date: IsoDate; years?: number };

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The date in `year` of a yearly event that started on `source` (29 February → 28 February in other years). */
export function inYear(source: IsoDate, year: number): IsoDate {
  const md = source.slice(5);
  return `${year}-${md === "02-29" && !isLeap(year) ? "02-28" : md}`;
}

/** The next occurrence on or after `today`. */
export function nextOccurrence(source: IsoDate, today: IsoDate): IsoDate {
  const y = Number(today.slice(0, 4));
  const thisYear = inYear(source, y);
  return thisYear >= today ? thisYear : inYear(source, y + 1);
}

/**
 * The celebrations from `today` for `days` days, soonest first. Birthdays never
 * carry the year or the age; work anniversaries start from the first full year.
 */
export function upcomingCelebrations(people: CelebrationInput[], today: IsoDate, days = 30): Celebration[] {
  const last = addDays(today, days - 1);
  const out: Celebration[] = [];
  for (const p of people) {
    if (p.birthDate) {
      const date = nextOccurrence(p.birthDate, today);
      if (date <= last) out.push({ personId: p.personId, name: p.name, kind: "birthday", date });
    }
    if (p.firstStart) {
      const date = nextOccurrence(p.firstStart, today);
      const years = Number(date.slice(0, 4)) - Number(p.firstStart.slice(0, 4));
      if (years >= 1 && date <= last) out.push({ personId: p.personId, name: p.name, kind: "work", date, years });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "ro"));
}

export const celebrationText = (c: Celebration) => (c.kind === "birthday" ? "Zi de naștere" : `${c.years} ${c.years === 1 ? "an" : "ani"} în firmă`);
