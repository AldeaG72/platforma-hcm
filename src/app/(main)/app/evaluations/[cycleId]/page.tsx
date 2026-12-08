import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { DownloadButton } from "@/components/download-button";
import { PageHeader } from "@/components/page-header";
import { EvaluatorForm } from "@/components/performance/evaluation-forms";
import { EvaluationStateBadge, ScoreDots } from "@/components/performance/evaluation-ui";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo } from "@/lib/dates";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { evaluatorChoices, getCycle } from "@/server/performance";
import { closeCycleAction, setEvaluatorAction } from "../actions";

export const metadata = { title: "Evaluare" };

/** HR: one cycle's progress. */
export default async function CyclePage({ params }: { params: Promise<{ cycleId: string }> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const actor = await leaveActorOf(viewer);
  const { cycleId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(cycleId)) notFound();
  const [data, people] = await Promise.all([getCycle(actor, cycleId), evaluatorChoices(actor)]);
  if (!data) notFound();
  const { cycle, rows } = data;
  const open = cycle.status === "open";
  const count = (s: string) => rows.filter((r) => r.state === s).length;
  const stats: [string, number][] = [
    ["Autoevaluare", count("self")],
    ["La evaluator", count("manager")],
    ["De luat la cunoștință", count("acknowledge")],
    ["Încheiate", count("done")],
  ];
  return (
    <>
      <PageHeader
        title={cycle.name}
        description={`${formatRo(cycle.periodFrom)} – ${formatRo(cycle.periodTo)} · termen ${formatRo(cycle.dueOn)} · ${open ? "în desfășurare" : "închisă"}`}
        actions={
          <>
            <DownloadButton href={`/app/evaluations/${cycle.id}/export`}>Export Excel</DownloadButton>
            {open ? (
              <ActionButton action={closeCycleAction.bind(null, cycle.id)} confirm="Închideți evaluarea? Angajații și evaluatorii nu vor mai putea completa.">
                Închide evaluarea
              </ActionButton>
            ) : null}
          </>
        }
      />
      <section aria-label="Stadiu" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(([label, n]) => (
          <Card key={label} className="p-4">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{n}</p>
          </Card>
        ))}
      </section>
      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Angajat</TableHead>
              <TableHead className="hidden md:table-cell">Departament</TableHead>
              <TableHead>Evaluator</TableHead>
              <TableHead>Stadiu</TableHead>
              <TableHead className="hidden lg:table-cell">Media auto.</TableHead>
              <TableHead className="hidden lg:table-cell">Media evaluator</TableHead>
              <TableHead>Calificativ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`/app/evaluation/${r.id}`} className="font-medium hover:underline">
                    {r.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {r.jobTitle} · marca {r.employeeNo}
                  </div>
                </TableCell>
                <TableCell className="hidden md:table-cell">{r.departmentName ?? "—"}</TableCell>
                <TableCell>
                  {open && r.state !== "acknowledge" && r.state !== "done" ? (
                    <details>
                      <summary className="cursor-pointer text-sm">{r.evaluatorName ?? <span className="text-warning-text">fără evaluator</span>}</summary>
                      <div className="mt-2">
                        <EvaluatorForm action={setEvaluatorAction.bind(null, r.id, cycle.id)} people={people.filter((p) => p.id !== r.personId)} current={r.evaluatorPersonId} />
                      </div>
                    </details>
                  ) : (
                    (r.evaluatorName ?? "—")
                  )}
                </TableCell>
                <TableCell>
                  <EvaluationStateBadge state={r.state} />
                </TableCell>
                <TableCell className="hidden tabular-nums lg:table-cell">{r.selfAverage?.toLocaleString("ro-RO") ?? "—"}</TableCell>
                <TableCell className="hidden tabular-nums lg:table-cell">{r.managerAverage?.toLocaleString("ro-RO") ?? "—"}</TableCell>
                <TableCell>
                  <ScoreDots value={r.overall} />
                </TableCell>
              </TableRow>
            ))}
            {!rows.length ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                  Niciun contract activ în perioadă.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
