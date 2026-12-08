import { addDays, type IsoDate } from "./dates";
import { shiftMonthKey as shiftMonth } from "./timesheet";

/** The customizable HR dashboard (SPEC §6.16). */
export type ChartType = "bar" | "line" | "pie";
export type DashboardPeriod = "month" | "year" | "last12";
export type WidgetKey =
  | "headcount"
  | "hires_exits"
  | "turnover"
  | "absent_today"
  | "pending"
  | "awaiting_signature"
  | "timesheet_status"
  | "alerts"
  | "headcount_trend"
  | "by_department"
  | "by_work_point"
  | "by_work_mode"
  | "age"
  | "seniority"
  | "leave_by_month"
  | "negative_balances"
  | "cost_by_department"
  | "cost_by_center"
  | "missing_data"
  | "celebrations"
  | "absenteeism"
  | "averages"
  | "probation";

export type SeriesPoint = { label: string; value: number; value2?: number };
export type DashboardWidget = { key: WidgetKey; chart?: ChartType };
export type DashboardLayout = { widgets: DashboardWidget[]; period: DashboardPeriod };

export const PERIOD_LABELS: Record<DashboardPeriod, string> = { month: "Luna aceasta", year: "Anul acesta", last12: "Ultimele 12 luni" };
export const CHART_LABELS: Record<ChartType, string> = { bar: "Bare", line: "Linie", pie: "Plăcintă" };

export const WIDGETS: { key: WidgetKey; title: string; description: string; charts: ChartType[]; wide?: boolean }[] = [
  { key: "headcount", title: "Angajați activi", description: "Persoanele cu contract activ azi (și numărul de contracte).", charts: [] },
  { key: "turnover", title: "Fluctuație", description: "Ieșiri raportate la efectivul mediu din perioadă.", charts: [] },
  { key: "pending", title: "Cereri în așteptare", description: "Concedii de aprobat, solicitări de documente, corectări de date.", charts: [] },
  { key: "alerts", title: "Alerte", description: "Probe, expirări, contracte determinate și celelalte alerte.", charts: [] },
  { key: "absent_today", title: "Cine lipsește azi", description: "Concediile aprobate care includ ziua de azi.", charts: [] },
  { key: "awaiting_signature", title: "Documente fără copie semnată", description: "Documente generate care așteaptă copia semnată.", charts: [] },
  { key: "timesheet_status", title: "Starea pontajului", description: "Luna trecută și luna curentă.", charts: [] },
  { key: "hires_exits", title: "Angajări și plecări", description: "Pe luni, în perioada aleasă.", charts: ["bar", "line"], wide: true },
  { key: "headcount_trend", title: "Efectiv în timp", description: "Contracte active la sfârșitul fiecărei luni.", charts: ["line", "bar"], wide: true },
  { key: "leave_by_month", title: "Concedii pe lună", description: "Zile de CO și de CM aprobate, după luna de început.", charts: ["bar", "line"], wide: true },
  { key: "by_department", title: "Pe departamente", description: "Angajați activi pe departamente.", charts: ["bar", "pie"] },
  { key: "by_work_point", title: "Pe puncte de lucru", description: "Angajați activi pe puncte de lucru.", charts: ["bar", "pie"] },
  { key: "by_work_mode", title: "Pe mod de lucru", description: "La birou, hibrid, la distanță, pe teren.", charts: ["pie", "bar"] },
  { key: "age", title: "Vârstă", description: "Grupe de vârstă ale angajaților activi.", charts: ["bar", "pie"] },
  { key: "seniority", title: "Vechime în firmă", description: "Grupe de vechime ale angajaților activi.", charts: ["bar", "pie"] },
  { key: "negative_balances", title: "Solduri CO negative", description: "Angajați care au luat mai mult CO decât li se cuvine în an.", charts: [] },
  { key: "cost_by_department", title: "Cost pe departament", description: "Cost de bază (salariile de bază din profil, lunar) și cost real (costul total angajator din statele aprobate, media lunară pe perioadă).", charts: ["bar"] },
  { key: "missing_data", title: "Date lipsă", description: "Angajați activi cu date incomplete în profil: CNP, act de identitate, adresă, IBAN, program, departament, manager, cod COR, contact de urgență.", charts: [] },
  { key: "absenteeism", title: "Absenteism medical", description: "Zilele de concediu medical aprobate în perioadă, raportate la zilele calendaristice ale efectivului activ.", charts: [] },
  { key: "averages", title: "Vechime medie", description: "Vechimea medie în firmă și vârsta medie a angajaților activi.", charts: [] },
  { key: "probation", title: "În perioada de probă", description: "Angajații activi a căror perioadă de probă nu s-a încheiat, cu data de final.", charts: [] },
  { key: "celebrations", title: "Aniversări", description: "Zile de naștere și ani în firmă în următoarele 30 de zile, doar pentru cei care și-au dat acordul.", charts: [] },
  { key: "cost_by_center", title: "Cost pe centru de cost", description: "Cost de bază (salariile de bază din profil, lunar) și cost real (costul total angajator din statele aprobate, media lunară pe perioadă).", charts: ["bar"] },
];

export const WIDGET_KEYS = WIDGETS.map((w) => w.key);
export const widgetDef = (key: WidgetKey) => WIDGETS.find((w) => w.key === key)!;

/** Platform default for a company that did not set its own (de confirmat). */
export const DEFAULT_LAYOUT: DashboardLayout = {
  period: "year",
  widgets: [
    { key: "headcount" },
    { key: "turnover" },
    { key: "pending" },
    { key: "alerts" },
    { key: "missing_data" },
    { key: "absent_today" },
    { key: "timesheet_status" },
    { key: "awaiting_signature" },
    { key: "hires_exits", chart: "bar" },
    { key: "headcount_trend", chart: "line" },
    { key: "by_department", chart: "bar" },
    { key: "leave_by_month", chart: "bar" },
  ],
};

const isPeriod = (v: unknown): v is DashboardPeriod => v === "month" || v === "year" || v === "last12";

/** Keeps known widgets once each, in order, with an allowed chart type (else the first one). */
export function normalizeLayout(raw: unknown): DashboardLayout {
  const r = (raw ?? {}) as { widgets?: unknown; period?: unknown };
  const seen = new Set<string>();
  const widgets: DashboardWidget[] = [];
  for (const w of Array.isArray(r.widgets) ? r.widgets : []) {
    const key = (w as { key?: unknown })?.key;
    if (typeof key !== "string" || seen.has(key) || !WIDGET_KEYS.includes(key as WidgetKey)) continue;
    seen.add(key);
    const def = widgetDef(key as WidgetKey);
    const chart = (w as { chart?: unknown }).chart;
    widgets.push(def.charts.length ? { key: def.key, chart: def.charts.includes(chart as ChartType) ? (chart as ChartType) : def.charts[0] } : { key: def.key });
  }
  return { widgets, period: isPeriod(r.period) ? r.period : "year" };
}

/** Reads the customize form: one checkbox, position and chart select per widget. */
export function layoutFromForm(form: { get(name: string): unknown; getAll?(name: string): unknown[] }): DashboardLayout {
  const items = WIDGETS.map((w, i) => ({ key: w.key, on: form.get(`on_${w.key}`) === "on", pos: Number(form.get(`pos_${w.key}`) ?? i), chart: form.get(`chart_${w.key}`) }))
    .filter((x) => x.on)
    .sort((a, b) => (Number.isFinite(a.pos) ? a.pos : 999) - (Number.isFinite(b.pos) ? b.pos : 999));
  return normalizeLayout({ widgets: items.map((x) => ({ key: x.key, chart: x.chart })), period: form.get("period") });
}

const monthKey = (d: IsoDate) => d.slice(0, 7);
export const monthEnd = (month: string): IsoDate => addDays(`${shiftMonth(month, 1)}-01`, -1);

/**
 * Dates of the period and the months shown in charts. Totals (hires, exits,
 * turnover) use from–to; charts over time show months. For "luna aceasta" the
 * charts show the last 6 months for context (de confirmat).
 */
export function periodRange(period: DashboardPeriod, today: IsoDate): { from: IsoDate; to: IsoDate; months: string[] } {
  const cur = monthKey(today);
  const span = (first: string) => {
    const months: string[] = [];
    for (let m = first; m <= cur; m = shiftMonth(m, 1)) months.push(m);
    return months;
  };
  if (period === "month") return { from: `${cur}-01`, to: today, months: span(shiftMonth(cur, -5)) };
  if (period === "year") return { from: `${today.slice(0, 4)}-01-01`, to: today, months: span(`${today.slice(0, 4)}-01`) };
  const first = shiftMonth(cur, -11);
  return { from: `${first}-01`, to: today, months: span(first) };
}

/** Short month label for charts: "ian. 26". */
const SHORT = ["ian.", "feb.", "mar.", "apr.", "mai", "iun.", "iul.", "aug.", "sept.", "oct.", "nov.", "dec."];
export const shortMonth = (month: string) => `${SHORT[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;

/** Keeps the largest `max - 1` slices and folds the rest into "Altele" (fixed hue order, never cycled). */
export function foldOther<T extends { label: string; value: number; value2?: number }>(rows: T[], max = 7): SeriesPoint[] {
  const key = (r: T) => Math.max(r.value, r.value2 ?? 0);
  const sorted = [...rows].sort((a, b) => key(b) - key(a)).map((r) => (r.value2 === undefined ? { label: r.label, value: r.value } : { label: r.label, value: r.value, value2: r.value2 }));
  if (sorted.length <= max) return sorted;
  const head = sorted.slice(0, max - 1);
  const tail = sorted.slice(max - 1);
  const other: SeriesPoint = { label: "Altele", value: tail.reduce((s, r) => s + r.value, 0) };
  if (tail.some((r) => r.value2 !== undefined)) other.value2 = tail.reduce((s, r) => s + (r.value2 ?? 0), 0);
  return [...head, other];
}

/**
 * The profile fields HR usually needs for payroll, REVISAL and emergencies
 * (de confirmat: the list). Only says what is missing, never the values.
 */
export type ProfileGapInput = {
  person: { cnp: string | null; idSeries: string | null; idNumber: string | null; domicileAddress: string | null; iban: string | null; emergencyContactPhone: string | null };
  contract: { workScheduleId: string | null; departmentId: string | null; managerPersonId: string | null; corCode: string | null };
};

export const PROFILE_GAPS: { key: string; label: string; missing: (r: ProfileGapInput) => boolean }[] = [
  { key: "cnp", label: "CNP", missing: (r) => !r.person.cnp?.trim() },
  { key: "id_doc", label: "act de identitate", missing: (r) => !r.person.idSeries?.trim() || !r.person.idNumber?.trim() },
  { key: "address", label: "adresă de domiciliu", missing: (r) => !r.person.domicileAddress?.trim() },
  { key: "iban", label: "IBAN", missing: (r) => !r.person.iban?.trim() },
  { key: "schedule", label: "program de lucru", missing: (r) => !r.contract.workScheduleId },
  { key: "department", label: "departament", missing: (r) => !r.contract.departmentId },
  { key: "manager", label: "manager", missing: (r) => !r.contract.managerPersonId },
  { key: "cor", label: "cod COR", missing: (r) => !r.contract.corCode?.trim() },
  { key: "emergency", label: "contact de urgență", missing: (r) => !r.person.emergencyContactPhone?.trim() },
];

/** The labels of the missing fields, in the order above. */
export const profileGaps = (r: ProfileGapInput) => PROFILE_GAPS.filter((g) => g.missing(r)).map((g) => g.label);
