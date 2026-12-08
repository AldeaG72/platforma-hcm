import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { AcknowledgeForm, ManagerForm, SelfForm } from "@/components/performance/evaluation-forms";
import { EvaluationStateBadge, ScoreDots, ScoresTable } from "@/components/performance/evaluation-ui";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import { SCALE } from "@/lib/performance";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { AccessError } from "@/server/leave";
import { getEvaluation } from "@/server/performance";
import { acknowledgeAction, managerAction, selfAction } from "../../evaluations/actions";

export const metadata = { title: "Evaluare" };

const time = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

function Text({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div>
      <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
      <p className="mt-1 whitespace-pre-line text-sm">{value}</p>
    </div>
  );
}

/** One evaluation, for the employee, the evaluator or HR (the server decides who sees what). */
export default async function EvaluationPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireCompanyRole(["hr", "manager", "employee"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  let e;
  try {
    e = await getEvaluation(await leaveActorOf(viewer), id);
  } catch (err) {
    if (err instanceof AccessError) notFound();
    throw err;
  }
  if (!e) notFound();
  const back = e.role === "hr" ? { href: `/app/evaluations/${e.cycle.id}`, label: e.cycle.name } : e.role === "evaluator" ? { href: "/app/team/evaluations", label: "Evaluările echipei" } : { href: "/app/me/evaluations", label: "Evaluările mele" };
  const canSelf = e.role === "self" && e.cycle.open && !e.self.submittedAt;
  const canManager = e.role === "evaluator" && e.cycle.open && !e.manager?.submittedAt;
  const canAck = e.role === "self" && !!e.manager?.submittedAt && !e.acknowledgedAt;
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={back.href} className="text-muted-foreground hover:text-foreground">
          ← {back.label}
        </Link>
      </p>
      <PageHeader
        title={e.role === "self" ? e.cycle.name : e.name}
        description={`${e.role === "self" ? e.jobTitle : `${e.jobTitle} · ${e.cycle.name}`} · perioada ${formatRo(e.cycle.periodFrom)} – ${formatRo(e.cycle.periodTo)} · termen ${formatRo(e.cycle.dueOn)}`}
        actions={<EvaluationStateBadge state={e.state} />}
      />
      {!e.cycle.open && (canSelf || canManager) ? <Alert className="mb-4">Evaluarea a fost închisă de HR.</Alert> : null}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="grid content-start gap-6">
          {canSelf ? (
            <Card>
              <CardHeader>
                <CardTitle>Autoevaluare</CardTitle>
                <CardDescription>Cum apreciați propria activitate în perioada evaluată? Evaluatorul vede răspunsurile după ce le trimiteți.</CardDescription>
              </CardHeader>
              <CardContent>
                <SelfForm action={selfAction.bind(null, e.id)} criteria={e.cycle.criteria} />
              </CardContent>
            </Card>
          ) : null}
          {canManager ? (
            <Card>
              <CardHeader>
                <CardTitle>Evaluarea dumneavoastră</CardTitle>
                <CardDescription>{e.self.submittedAt ? "Autoevaluarea angajatului este în dreapta." : "Angajatul nu a trimis încă autoevaluarea; puteți evalua oricum."}</CardDescription>
              </CardHeader>
              <CardContent>
                <ManagerForm action={managerAction.bind(null, e.id)} criteria={e.cycle.criteria} />
              </CardContent>
            </Card>
          ) : null}
          {!canSelf && !canManager ? (
            <Card>
              <CardHeader>
                <CardTitle>Note pe criterii</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-5">
                <ScoresTable criteria={e.cycle.criteria} self={e.self.scores} manager={e.manager?.scores} />
                {e.role === "self" && !e.manager ? <p className="text-sm text-muted-foreground">Evaluarea managerului apare aici după ce o trimite.</p> : null}
                <Text label="Comentariul angajatului" value={e.self.comment} />
                <Text label="Comentariul evaluatorului" value={e.manager?.comment} />
                <Text label="Obiective pentru perioada următoare" value={e.manager?.goals} />
                <Text label="Comentariu la luarea la cunoștință" value={e.employeeComment} />
              </CardContent>
            </Card>
          ) : null}
          {canAck ? (
            <Card>
              <CardHeader>
                <CardTitle>Luare la cunoștință</CardTitle>
                <CardDescription>Confirmați că ați citit evaluarea. Puteți adăuga un comentariu.</CardDescription>
              </CardHeader>
              <CardContent>
                <AcknowledgeForm action={acknowledgeAction.bind(null, e.id)} />
              </CardContent>
            </Card>
          ) : null}
        </div>
        <aside className="grid content-start gap-4">
          <Card className="p-5">
            <p className="text-sm text-muted-foreground">Calificativ general</p>
            {e.manager?.overall ? (
              <>
                <div className="mt-2">
                  <ScoreDots value={e.manager.overall} />
                </div>
                <p className="mt-1 font-semibold">{SCALE[e.manager.overall]}</p>
              </>
            ) : (
              <p className="mt-2 text-sm">Încă nu este stabilit.</p>
            )}
            <dl className="mt-4 grid gap-2 border-t pt-4 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Evaluator</dt>
                <dd className="text-right">{e.evaluatorName ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Autoevaluare</dt>
                <dd>{e.self.submittedAt ? time.format(e.self.submittedAt) : "netrimisă"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Evaluare</dt>
                <dd>{e.manager?.submittedAt ? time.format(e.manager.submittedAt) : "netrimisă"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Luare la cunoștință</dt>
                <dd>{e.acknowledgedAt ? time.format(e.acknowledgedAt) : "—"}</dd>
              </div>
            </dl>
          </Card>
          {canManager && e.self.scores ? (
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-semibold">Autoevaluarea angajatului</h2>
              <ul className="grid gap-2 text-sm">
                {e.cycle.criteria.map((c) => (
                  <li key={c.key} className="flex items-center justify-between gap-3">
                    <span className="min-w-0">{c.label}</span>
                    <ScoreDots value={e.self.scores?.[c.key]} />
                  </li>
                ))}
              </ul>
              {e.self.comment ? <p className="mt-3 whitespace-pre-line border-t pt-3 text-sm text-muted-foreground">{e.self.comment}</p> : null}
            </Card>
          ) : null}
        </aside>
      </div>
    </>
  );
}
