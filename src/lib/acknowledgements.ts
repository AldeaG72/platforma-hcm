// Documents to acknowledge (SPEC §6.8): the button becomes active only after
// every page was scrolled to and at least 30 seconds in total were spent on the
// document. Time is counted on the server from the browser's heartbeats.

export type AckKind = "ssm" | "internal_rules" | "policy" | "other";

export const ACK_KIND_LABELS: Record<AckKind, string> = {
  ssm: "Instruire SSM",
  internal_rules: "Regulament intern",
  policy: "Politică internă",
  other: "Alt document",
};

/** Minimum time on the document before "Am luat la cunoștință" (SPEC §6.8). */
export const MIN_READ_SECONDS = 30;
/** The browser sends a heartbeat every few seconds while the document is visible. */
export const HEARTBEAT_SECONDS = 5;
/** A heartbeat never adds more than this: a sleeping tab or a long pause does not count as reading. */
export const MAX_BEAT_SECONDS = 15;
/** Longer documents are refused at upload (pages are rendered as images). */
export const MAX_PAGES = 80;

/** Seconds a heartbeat adds: the time since the previous one, capped; the first adds nothing. */
export function beatSeconds(lastBeatAt: Date | null, now: Date): number {
  if (!lastBeatAt) return 0;
  const s = Math.floor((now.getTime() - lastBeatAt.getTime()) / 1000);
  return Math.max(0, Math.min(s, MAX_BEAT_SECONDS));
}

/** Pages seen so far plus the ones reported now (only valid indexes, sorted, unique). */
export function mergePages(seen: number[], reported: unknown, pageCount: number): number[] {
  const add = Array.isArray(reported) ? reported.filter((p): p is number => Number.isInteger(p) && p >= 0 && p < pageCount) : [];
  return [...new Set([...seen, ...add])].sort((a, b) => a - b);
}

export type ReadingState = { pagesSeen: number[]; secondsSpent: number; pageCount: number };

/** Whether the person may confirm, and what is still missing (Romanian, for the screen). */
export function ackReadiness(r: ReadingState): { ready: boolean; missing: string[] } {
  const missing: string[] = [];
  const left = r.pageCount - r.pagesSeen.length;
  if (left > 0) missing.push(left === 1 ? "mai este o pagină de parcurs" : `mai sunt ${left} pagini de parcurs`);
  const sec = MIN_READ_SECONDS - r.secondsSpent;
  if (sec > 0) missing.push(sec === 1 ? "încă o secundă" : `încă ${sec} secunde`);
  return { ready: missing.length === 0, missing };
}

/** Whether a document applies to a person, by the departments of their active contracts. */
export function ackApplies(departmentIds: string[] | null, personDepartments: (string | null)[]): boolean {
  if (!departmentIds || departmentIds.length === 0) return true;
  return personDepartments.some((d) => d !== null && departmentIds.includes(d));
}

export type AckPersonStatus = "confirmed" | "outdated" | "pending";

/** Confirmed the current version, confirmed only an older one, or never. */
export function ackStatusOf(currentVersion: number, confirmedVersions: number[]): AckPersonStatus {
  if (confirmedVersions.includes(currentVersion)) return "confirmed";
  return confirmedVersions.length ? "outdated" : "pending";
}

export const ACK_STATUS_LABELS: Record<AckPersonStatus, string> = {
  confirmed: "Confirmat",
  outdated: "Versiune nouă neconfirmată",
  pending: "Neconfirmat",
};
