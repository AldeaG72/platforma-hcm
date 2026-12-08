import { Badge } from "@/components/ui/badge";
import { EVALUATION_STATE_LABELS, SCALE, type EvaluationCriterion, type EvaluationState, type Scores } from "@/lib/performance";
import { cn } from "@/lib/utils";

const TONE: Record<EvaluationState, "secondary" | "info" | "warning" | "success"> = { self: "secondary", manager: "info", acknowledge: "warning", done: "success" };

export function EvaluationStateBadge({ state }: { state: EvaluationState }) {
  return <Badge variant={TONE[state]}>{EVALUATION_STATE_LABELS[state]}</Badge>;
}

/** A score as five dots plus the number (readable without colour). */
export function ScoreDots({ value }: { value: number | null | undefined }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-2" title={SCALE[value]}>
      <span className="inline-flex gap-0.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={cn("size-2 rounded-full", i <= value ? "bg-primary" : "bg-muted")} />
        ))}
      </span>
      <span className="tabular-nums font-medium">{value}</span>
      <span className="sr-only">din 5 ({SCALE[value]})</span>
    </span>
  );
}

/** Criteria with the self-assessment and the evaluator's scores side by side. */
export function ScoresTable({ criteria, self, manager }: { criteria: EvaluationCriterion[]; self?: Scores | null; manager?: Scores | null }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-medium">Criteriu</th>
            <th className="px-4 py-2 font-medium">Autoevaluare</th>
            <th className="px-4 py-2 font-medium">Evaluator</th>
          </tr>
        </thead>
        <tbody>
          {criteria.map((c) => (
            <tr key={c.key} className="border-t">
              <td className="px-4 py-2.5">{c.label}</td>
              <td className="px-4 py-2.5">
                <ScoreDots value={self?.[c.key]} />
              </td>
              <td className="px-4 py-2.5">
                <ScoreDots value={manager?.[c.key]} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
