/** Performance evaluation rules (de confirmat with HR: criteria, scale, flow). */
export type EvaluationCriterion = { key: string; label: string };
export type Scores = Record<string, number>;

export const DEFAULT_CRITERIA: EvaluationCriterion[] = [
  { key: "quality", label: "Calitatea muncii" },
  { key: "productivity", label: "Productivitate și respectarea termenelor" },
  { key: "knowledge", label: "Cunoștințe profesionale" },
  { key: "teamwork", label: "Lucrul în echipă și comunicare" },
  { key: "initiative", label: "Inițiativă și responsabilitate" },
];

/** The 1–5 scale. */
export const SCALE: Record<number, string> = {
  1: "Sub așteptări",
  2: "Parțial la nivelul așteptărilor",
  3: "La nivelul așteptărilor",
  4: "Peste așteptări",
  5: "Excepțional",
};

/** Criteria from the HR form: one per line, max 12, deduplicated. */
export function parseCriteria(text: string): { ok: true; criteria: EvaluationCriterion[] } | { ok: false; error: string } {
  const labels = [...new Set(text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))];
  if (!labels.length) return { ok: false, error: "Adăugați cel puțin un criteriu." };
  if (labels.length > 12) return { ok: false, error: "Cel mult 12 criterii." };
  if (labels.some((l) => l.length > 120)) return { ok: false, error: "Un criteriu are cel mult 120 de caractere." };
  return { ok: true, criteria: labels.map((label, i) => ({ key: `c${i + 1}`, label })) };
}

/** Scores from a form (`score_<key>`): every criterion 1–5. */
export function parseScores(raw: Record<string, unknown>, criteria: EvaluationCriterion[]): { ok: true; scores: Scores } | { ok: false; errors: Record<string, string[]> } {
  const scores: Scores = {};
  const errors: Record<string, string[]> = {};
  for (const c of criteria) {
    const n = Number(String(raw[`score_${c.key}`] ?? "").trim());
    if (!Number.isInteger(n) || n < 1 || n > 5) errors[`score_${c.key}`] = ["Alegeți o notă de la 1 la 5."];
    else scores[c.key] = n;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, scores };
}

/** Average of the scores, one decimal; null without scores. */
export function averageScore(scores: Scores | null | undefined): number | null {
  const v = Object.values(scores ?? {});
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
}

export type EvaluationState = "self" | "manager" | "acknowledge" | "done";
export const EVALUATION_STATE_LABELS: Record<EvaluationState, string> = {
  self: "Autoevaluare",
  manager: "La evaluator",
  acknowledge: "De luat la cunoștință",
  done: "Încheiată",
};

/** Where an evaluation is: the employee's self-assessment, then the manager, then the employee reads it. */
export function evaluationState(e: { selfSubmittedAt: Date | null; managerSubmittedAt: Date | null; acknowledgedAt: Date | null }): EvaluationState {
  if (e.acknowledgedAt) return "done";
  if (e.managerSubmittedAt) return "acknowledge";
  if (e.selfSubmittedAt) return "manager";
  return "self";
}
