import Link from "next/link";
import { Target } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { CycleForm } from "@/components/performance/evaluation-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { listCycles } from "@/server/performance";
import { todayIso } from "@/server/personnel";
import { createCycleAction } from "./actions";

export const metadata = { title: "Evaluări" };

/** HR: evaluation cycles and a new one. */
export default async function EvaluationsPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const cycles = await listCycles(await leaveActorOf(viewer));
  const year = Number(todayIso().slice(0, 4));
  return (
    <>
      <PageHeader title="Evaluări" description="Evaluarea performanței: autoevaluarea angajatului, evaluarea managerului și confirmarea de luare la cunoștință." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <section aria-label="Evaluări pornite" className="grid content-start gap-3">
          {cycles.length ? (
            cycles.map((c) => {
              const pct = c.total ? Math.round((c.evaluated / c.total) * 100) : 0;
              return (
                <Link key={c.id} href={`/app/evaluations/${c.id}`} className="group">
                  <Card className="p-5 transition-[box-shadow,border-color] group-hover:border-foreground/15 group-hover:shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2 className="font-semibold">{c.name}</h2>
                        <p className="text-sm text-muted-foreground">
                          {formatRo(c.periodFrom)} – {formatRo(c.periodTo)} · termen {formatRo(c.dueOn)}
                        </p>
                      </div>
                      <Badge variant={c.status === "open" ? "info" : "secondary"}>{c.status === "open" ? "În desfășurare" : "Închisă"}</Badge>
                    </div>
                    <div className="mt-4 grid gap-1.5">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>
                          {c.evaluated} din {c.total} evaluați · {c.acknowledged} confirmate
                        </span>
                        <span className="tabular-nums">{pct}%</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Evaluări completate">
                        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })
          ) : (
            <Card className="flex flex-col items-center gap-2 p-10 text-center">
              <Target className="size-6 text-muted-foreground/60" aria-hidden="true" />
              <p className="font-medium">Nicio evaluare pornită</p>
              <p className="max-w-sm text-sm text-muted-foreground">Porniți prima evaluare din formularul alăturat. Angajații și managerii o vor găsi în meniul lor, la „Evaluări”.</p>
            </Card>
          )}
        </section>
        <Card>
          <CardHeader>
            <CardTitle>Evaluare nouă</CardTitle>
            <CardDescription>Criteriile și scala de la 1 la 5 sunt propuse; le puteți modifica.</CardDescription>
          </CardHeader>
          <CardContent>
            <CycleForm action={createCycleAction} year={year} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
