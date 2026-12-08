import { parseIso, type IsoDate } from "./dates";

/** In-app alerts (SPEC §6.20). */
export type AlertKind =
  | "probation"
  | "id_expiry"
  | "permit_expiry"
  | "document_expiry"
  | "contract_end"
  | "addendum"
  | "awaiting_signature"
  | "sick_original"
  | "ack_pending"
  | "negative_leave"
  | "carryover_expiry"
  | "schedule_missing";

export type AlertSeverity = "danger" | "warning" | "info";

export type Alert = {
  kind: AlertKind;
  severity: AlertSeverity;
  /** The date the alert is about (expiry, end, due date); null when there is none. */
  date: IsoDate | null;
  personId: string | null;
  name: string;
  text: string;
  href: string;
};

export const ALERT_KIND_LABELS: Record<AlertKind, string> = {
  probation: "Final de perioadă de probă",
  id_expiry: "Act de identitate",
  permit_expiry: "Permis de ședere / aviz de muncă",
  document_expiry: "Documente cu termen (ex. fișa de aptitudine)",
  contract_end: "Contracte pe durată determinată",
  addendum: "Acte adiționale programate",
  awaiting_signature: "Documente care așteaptă copia semnată",
  sick_original: "Originale certificate medicale",
  ack_pending: "Documente de luat la cunoștință neconfirmate",
  negative_leave: "Solduri CO negative",
  carryover_expiry: "Zile de CO reportate care expiră",
  schedule_missing: "Program de lucru lipsă sau necompletat",
};

/** Alerts with a date ahead: how many days before they appear (notice) and become urgent. */
export type ThresholdKey = "probation" | "contract_end" | "identity" | "document_expiry" | "addendum" | "carryover_expiry";
export type Threshold = { notice: number; urgent: number };

/** What HR sets per company (Setări firmă → Alerte). */
export type AlertSettings = {
  enabled: Record<AlertKind, boolean>;
  days: Record<ThresholdKey, Threshold>;
  /** A generated document waiting for its signed copy becomes urgent after this many days. */
  signatureUrgentAfter: number;
};

export const THRESHOLD_LABELS: Record<ThresholdKey, { title: string; covers: AlertKind[] }> = {
  probation: { title: "Final de perioadă de probă", covers: ["probation"] },
  contract_end: { title: "Contracte pe durată determinată care se termină", covers: ["contract_end"] },
  identity: { title: "Acte de identitate, permise de ședere și avize de muncă", covers: ["id_expiry", "permit_expiry"] },
  document_expiry: { title: "Documente cu termen (ex. fișa de aptitudine)", covers: ["document_expiry"] },
  addendum: { title: "Acte adiționale cu dată de aplicare apropiată", covers: ["addendum"] },
  carryover_expiry: { title: "Zile de CO reportate care expiră", covers: ["carryover_expiry"] },
};

/** Platform defaults (SPEC §6.20: identity documents and permits 60 and 30 days ahead). */
export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  enabled: Object.fromEntries((Object.keys(ALERT_KIND_LABELS) as AlertKind[]).map((k) => [k, true])) as Record<AlertKind, boolean>,
  days: {
    probation: { notice: 45, urgent: 15 },
    contract_end: { notice: 45, urgent: 15 },
    identity: { notice: 60, urgent: 30 },
    document_expiry: { notice: 60, urgent: 30 },
    addendum: { notice: 30, urgent: 7 },
    carryover_expiry: { notice: 60, urgent: 30 },
  },
  signatureUrgentAfter: 14,
};

const MAX_DAYS = 365;
const intIn = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/** Stored settings merged over the defaults; anything invalid falls back to the default. */
export function resolveAlertSettings(raw: unknown): AlertSettings {
  const r = (raw ?? {}) as { enabled?: Record<string, unknown>; days?: Record<string, { notice?: unknown; urgent?: unknown }>; signatureUrgentAfter?: unknown };
  const out: AlertSettings = structuredClone(DEFAULT_ALERT_SETTINGS);
  for (const k of Object.keys(out.enabled) as AlertKind[]) if (typeof r.enabled?.[k] === "boolean") out.enabled[k] = r.enabled[k] as boolean;
  for (const k of Object.keys(out.days) as ThresholdKey[]) {
    const notice = intIn(r.days?.[k]?.notice, 1, MAX_DAYS);
    const urgent = intIn(r.days?.[k]?.urgent, 0, MAX_DAYS);
    if (notice !== null && urgent !== null && urgent <= notice) out.days[k] = { notice, urgent };
  }
  const sig = intIn(r.signatureUrgentAfter, 1, MAX_DAYS);
  if (sig !== null) out.signatureUrgentAfter = sig;
  return out;
}

/** Reads the settings form; errors per field, in Romanian. */
export function alertSettingsFromForm(form: { get(name: string): unknown }): { ok: true; settings: AlertSettings } | { ok: false; fieldErrors: Record<string, string[]> } {
  const errors: Record<string, string[]> = {};
  const settings: AlertSettings = structuredClone(DEFAULT_ALERT_SETTINGS);
  for (const k of Object.keys(settings.enabled) as AlertKind[]) settings.enabled[k] = form.get(`on_${k}`) === "on";
  for (const k of Object.keys(settings.days) as ThresholdKey[]) {
    const notice = intIn(form.get(`notice_${k}`), 1, MAX_DAYS);
    const urgent = intIn(form.get(`urgent_${k}`), 0, MAX_DAYS);
    if (notice === null) errors[`notice_${k}`] = [`Între 1 și ${MAX_DAYS} de zile.`];
    if (urgent === null) errors[`urgent_${k}`] = [`Între 0 și ${MAX_DAYS} de zile.`];
    else if (notice !== null && urgent > notice) errors[`urgent_${k}`] = ["Pragul de urgență nu poate fi mai mare decât cel de apariție."];
    if (notice !== null && urgent !== null) settings.days[k] = { notice, urgent };
  }
  const sig = intIn(form.get("signatureUrgentAfter"), 1, MAX_DAYS);
  if (sig === null) errors.signatureUrgentAfter = [`Între 1 și ${MAX_DAYS} de zile.`];
  else settings.signatureUrgentAfter = sig;
  return Object.keys(errors).length ? { ok: false, fieldErrors: errors } : { ok: true, settings };
}

/** Days from `today` to `date` (negative = in the past). */
export function daysUntil(date: IsoDate, today: IsoDate): number {
  return Math.round((parseIso(date).getTime() - parseIso(today).getTime()) / 86_400_000);
}

/**
 * Severity of a dated alert: shown `horizon` days ahead, urgent `urgent` days
 * ahead (defaults 60 and 30, SPEC §6.20); already past is the most urgent. Null = not yet.
 */
export function expirySeverity(date: IsoDate, today: IsoDate, horizon = 60, urgent = 30): AlertSeverity | null {
  const d = daysUntil(date, today);
  if (d < 0) return "danger";
  if (d <= urgent) return "warning";
  if (d <= horizon) return "info";
  return null;
}

/** Carried-over days still to be used (they are used first, de confirmat: planned days count as used). */
export function carryoverLeft(b: { carryover: number; carryoverExpired: number; taken: number; planned: number }): number {
  return Math.max(0, b.carryover - b.carryoverExpired - b.taken - b.planned);
}

const ORDER: Record<AlertSeverity, number> = { danger: 0, warning: 1, info: 2 };

/** Most urgent first, then by date (alerts without a date last within their level). */
export function sortAlerts<T extends Pick<Alert, "severity" | "date" | "name">>(alerts: T[]): T[] {
  return [...alerts].sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.name.localeCompare(b.name, "ro"));
}

/** Counts per severity, for badges. */
export function alertCounts(alerts: Pick<Alert, "severity">[]) {
  return { total: alerts.length, danger: alerts.filter((a) => a.severity === "danger").length, warning: alerts.filter((a) => a.severity === "warning").length };
}

/** "15 zile", "60 de zile" (Romanian adds "de" from 20 on, except numbers ending in 01–19). */
export function daysText(n: number): string {
  if (n === 1) return "o zi";
  const r = Math.abs(n) % 100;
  return `${n} ${n !== 0 && (r === 0 || r >= 20) ? "de " : ""}zile`;
}
