// Suspension and termination rules (SPEC §6.5) and the registers (SPEC §6.7).
// Pure functions: the server services and the forms share them.
// The legal-basis lists are proposals marked "de confirmat" in docs/PROGRESS.md.
import { addDays, parseIso, type IsoDate } from "./dates";
import { nthWorkingDay, type HolidayCheck } from "./working-days";

export type TerminationCategory = "voluntary" | "employer" | "law";

export const TERMINATION_CATEGORY_LABELS: Record<TerminationCategory, string> = {
  voluntary: "Voluntară",
  employer: "Inițiată de angajator",
  law: "De drept",
};

export type TerminationBasis = {
  code: string;
  /** Short label in lists. */
  label: string;
  /** Text that goes into the decision: "art. … din Legea nr. 53/2003 – Codul muncii". */
  legal: string;
  category: TerminationCategory;
  /** The termination date is proposed from the request date + notice. */
  usesNotice?: boolean;
  /** The probation notice template applies. */
  probation?: "employee" | "employer";
};

const CM = "din Legea nr. 53/2003 – Codul muncii, republicată, cu modificările și completările ulterioare";

export const TERMINATION_BASES: TerminationBasis[] = [
  { code: "art81_1", label: "Demisie cu preaviz", legal: `art. 81 alin. (1) ${CM}`, category: "voluntary", usesNotice: true },
  { code: "art81_8", label: "Demisie fără preaviz", legal: `art. 81 alin. (8) ${CM}`, category: "voluntary" },
  { code: "art55_b", label: "Acordul părților", legal: `art. 55 lit. b) ${CM}`, category: "voluntary" },
  { code: "art31_3_s", label: "Încetare în perioada de probă – la inițiativa salariatului", legal: `art. 31 alin. (3) ${CM}`, category: "voluntary", probation: "employee" },
  { code: "art31_3_a", label: "Încetare în perioada de probă – la inițiativa angajatorului", legal: `art. 31 alin. (3) ${CM}`, category: "employer", probation: "employer" },
  { code: "art56_1_i", label: "Expirarea contractului pe durată determinată", legal: `art. 56 alin. (1) lit. i) ${CM}`, category: "law" },
  { code: "art56_1_c", label: "Pensionare (limită de vârstă / invaliditate)", legal: `art. 56 alin. (1) lit. c) ${CM}`, category: "law" },
  { code: "art56_1_a", label: "Decesul salariatului", legal: `art. 56 alin. (1) lit. a) ${CM}`, category: "law" },
  { code: "art56_1_f", label: "Condamnare cu executarea pedepsei", legal: `art. 56 alin. (1) lit. f) ${CM}`, category: "law" },
  { code: "art56_1_g", label: "Retragerea avizelor / autorizațiilor necesare", legal: `art. 56 alin. (1) lit. g) ${CM}`, category: "law" },
  { code: "art61_a", label: "Concediere disciplinară", legal: `art. 61 lit. a) ${CM}`, category: "employer" },
  { code: "art61_c", label: "Concediere pentru inaptitudine fizică sau psihică", legal: `art. 61 lit. c) ${CM}`, category: "employer" },
  { code: "art61_d", label: "Concediere pentru necorespundere profesională", legal: `art. 61 lit. d) ${CM}`, category: "employer" },
  { code: "art65", label: "Concediere – desființarea locului de muncă", legal: `art. 65 alin. (1) ${CM}`, category: "employer" },
  { code: "other", label: "Alt temei (text manual)", legal: "", category: "voluntary" },
];

export const terminationBasis = (code: string) => TERMINATION_BASES.find((b) => b.code === code);

/** The last day worked is the day before the termination date (SPEC §6.5). */
export const lastWorkedDay = (terminationDate: IsoDate): IsoDate => addDays(terminationDate, -1);

/**
 * Resignation with notice: the notice (working days, as in the contract) runs
 * from the day after the request is registered; the termination date is the day
 * after the notice ends. Editable by HR. (Counting rule "de confirmat".)
 */
export function proposedResignationDate(requestDate: IsoDate, noticeWorkingDays: number, isHoliday: HolidayCheck): IsoDate {
  if (noticeWorkingDays <= 0) return addDays(requestDate, 1);
  return addDays(nthWorkingDay(addDays(requestDate, 1), noticeWorkingDays, isHoliday), 1);
}

/**
 * Annual leave earned in the termination year, pro rata to the calendar days
 * worked from 1 January (or the start date) to the last worked day, rounded to
 * the nearest whole day. (Rounding rule "de confirmat".)
 */
export function leaveEarned(annualDays: number, startDate: IsoDate, lastDay: IsoDate): number {
  const year = Number(lastDay.slice(0, 4));
  const from = startDate > `${year}-01-01` ? startDate : `${year}-01-01`;
  if (lastDay < from) return 0;
  const daysInYear = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
  const worked = (parseIso(lastDay).getTime() - parseIso(from).getTime()) / 86_400_000 + 1;
  return Math.round((annualDays * worked) / daysInYear);
}

/** Liquidation checklist (SPEC §6.5); HR ticks each item. */
export const LIQUIDATION_CHECKLIST: { key: string; label: string }[] = [
  { key: "equipment", label: "Echipamentul de lucru a fost predat" },
  { key: "laptop", label: "Laptopul, telefonul și accesoriile au fost predate" },
  { key: "cards", label: "Cardurile de acces și cheile au fost predate" },
  { key: "accounts", label: "Conturile IT au fost închise" },
  { key: "advances", label: "Avansurile spre decontare au fost decontate" },
  { key: "handover", label: "Predarea-primirea activității a fost făcută" },
  { key: "revisal", label: "Încetarea a fost transmisă în REVISAL" },
  { key: "payroll", label: "Payroll-ul a fost informat (lichidare, CO de compensat)" },
];

export const LIQUIDATION_DEBTS: { key: string; label: string }[] = [
  { key: "debit_avansuri", label: "Avansuri spre decontare" },
  { key: "debit_salariale", label: "Drepturi salariale achitate în plus" },
  { key: "debit_alte_drepturi", label: "Alte drepturi de personal achitate în plus" },
  { key: "debit_echipament", label: "Echipament de lucru" },
  { key: "debit_scule", label: "Scule și dispozitive" },
  { key: "debit_obiecte_inventar", label: "Alte obiecte de inventar" },
  { key: "debit_carduri", label: "Carduri electronice aparținând firmei" },
];

// ---------------------------------------------------------------- suspension

export type SuspensionReason = {
  code: string;
  label: string;
  /** Printed under the decision heading and after "solicită suspendarea…". */
  title: string;
  /** Short article reference used in Art. 1 of the decision. */
  article: string;
  /** Full legal basis ("În baza prevederilor …"). */
  legal: string;
};

const reason = (code: string, label: string, title: string, article: string, extra = ""): SuspensionReason => ({
  code,
  label,
  title,
  article,
  legal: article ? `${article} ${CM}${extra}` : "",
});

export const SUSPENSION_REASONS: SuspensionReason[] = [
  reason("child_care", "Concediu pentru creșterea copilului", "pe durata concediului pentru creșterea copilului", "art. 51 alin. (1) lit. a)", " și ale O.U.G. nr. 111/2010"),
  reason("sick_child", "Concediu pentru îngrijirea copilului bolnav", "pe durata concediului pentru îngrijirea copilului bolnav", "art. 51 alin. (1) lit. b)"),
  reason("unpaid_leave", "Concediu fără plată", "pe durata concediului fără plată", "art. 54"),
  reason("training", "Concediu pentru formare profesională", "pe durata concediului pentru formare profesională", "art. 51 alin. (1) lit. d)"),
  reason("maternity", "Concediu de maternitate", "pe durata concediului de maternitate", "art. 50 lit. a)"),
  reason("technical", "Întreruperea temporară a activității angajatorului", "pe durata întreruperii temporare a activității angajatorului", "art. 52 alin. (1) lit. c)"),
  reason("other", "Alt temei (text manual)", "", ""),
];

export const suspensionReason = (code: string) => SUSPENSION_REASONS.find((r) => r.code === code);

/** Whether a suspension covers a day: from start until the day before resumption (or the planned end). */
export function suspendedOn(s: { startDate: IsoDate; plannedEndDate: IsoDate | null; resumedOn: IsoDate | null }, day: IsoDate): boolean {
  if (day < s.startDate) return false;
  if (s.resumedOn) return day < s.resumedOn;
  return !s.plannedEndDate || day <= s.plannedEndDate;
}

/** Duration text used in the decision, e.g. "3 luni și 4 zile" or "nedeterminată". */
export function durationText(start: IsoDate, end: IsoDate | null): string {
  if (!end) return "nedeterminată, până la încetarea cauzei care a determinat suspendarea";
  const days = (parseIso(end).getTime() - parseIso(start).getTime()) / 86_400_000 + 1;
  return `${days} ${days === 1 ? "zi calendaristică" : "zile calendaristice"}`;
}

// ---------------------------------------------------------------- registers

export type RegisterKind = "contracts" | "incoming" | "outgoing" | "certificates";

export const REGISTER_LABELS: Record<RegisterKind, string> = {
  contracts: "Numere contracte",
  incoming: "Intrări",
  outgoing: "Ieșiri",
  certificates: "Adeverințe",
};

export const REGISTER_KINDS = Object.keys(REGISTER_LABELS) as RegisterKind[];

/** The number HR is likely to type next: one above the last used, never below the start number. */
export function suggestedNumber(startNumber: number, used: number[]): number {
  const last = used.length ? Math.max(...used) : startNumber - 1;
  return Math.max(last + 1, startNumber);
}
