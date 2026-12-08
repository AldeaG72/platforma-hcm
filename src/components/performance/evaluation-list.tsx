import Link from "next/link";
import { Target } from "lucide-react";
import { EvaluationStateBadge, ScoreDots } from "@/components/performance/evaluation-ui";
import { Card } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import type { EvaluationState } from "@/lib/performance";

export type EvaluationItem = { id: string; title: string; subtitle: string; dueOn: string; open: boolean; state: EvaluationState; overall: number | null; todo: boolean };

/** A list of evaluations to open, the ones waiting for the viewer first. */
export function EvaluationList({ items, empty }: { items: EvaluationItem[]; empty: string }) {
  if (!items.length)
    return (
      <Card className="flex flex-col items-center gap-2 p-10 text-center">
        <Target className="size-6 text-muted-foreground/60" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{empty}</p>
      </Card>
    );
  const sorted = [...items].sort((a, b) => Number(b.todo) - Number(a.todo));
  return (
    <ul className="grid gap-3">
      {sorted.map((i) => (
        <li key={i.id}>
          <Link href={`/app/evaluation/${i.id}`} className="group block">
            <Card className="flex flex-wrap items-center gap-4 p-4 transition-[box-shadow,border-color] group-hover:border-foreground/15 group-hover:shadow-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{i.title}</p>
                <p className="text-sm text-muted-foreground">
                  {i.subtitle} · {i.open ? `termen ${formatRo(i.dueOn)}` : "închisă"}
                </p>
              </div>
              {i.overall ? <ScoreDots value={i.overall} /> : null}
              <EvaluationStateBadge state={i.state} />
              {i.todo ? <span className="text-sm font-medium text-primary">Completează →</span> : null}
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  );
}
