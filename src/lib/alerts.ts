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
  | "carryover_expiry";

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
};

/** Kinds a manager sees for their team (de confirmat: no identity documents, salaries or medical details). */
export const MANAGER_ALERT_KINDS: AlertKind[] = ["probation", "contract_end", "document_expiry", "ack_pending"];

/** Days from `today` to `date` (negative = in the past). */
export function daysUntil(date: IsoDate, today: IsoDate): number {
  return Math.round((parseIso(date).getTime() - parseIso(today).getTime()) / 86_400_000);
}

/**
 * Expiring documents are flagged 60 days ahead and become urgent 30 days ahead
 * (SPEC §6.20); already expired ones are the most urgent. Null = not yet.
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
