import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelForm, DecisionForm, OriginalForm } from "@/components/leave/leave-actions";
import { daysText, LeaveStatusBadge, period } from "@/components/leave/leave-ui";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import { LEAVE_ACTION_LABELS } from "@/lib/leave";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { signedFileUrl } from "@/server/documents";
import { decisionContext, getLeaveRequest } from "@/server/leave";
import { todayIso } from "@/server/personnel";
import { DownloadButton } from "@/components/download-button";

export const metadata = { title: "Cerere de concediu" };

const time = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

/** One request: details, history and what the viewer can do with it (checked again on the server). */
export default async function LeaveRequestPage({ params, searchParams }: { params: Promise<{ rid: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr", "manager", "employee"]);
  const actor = await leaveActorOf(viewer);
  const { rid } = await params;
  const sp = await searchParams;
  const today = todayIso();
  const detail = await getLeaveRequest(actor, rid, today);
  if (!detail) notFound();
  const { request: r, events, step, canDecide, canCancel, earliestCancel, originalDue } = detail;
  const own = r.personId === actor.personId;
  const ctx = canDecide ? await decisionContext(actor, rid, today) : null;
  const showMedical = actor.isHr || own;
  const back = own ? "/app/me/requests" : actor.isHr ? "/app/leave" : "/app/team/approvals";

  const facts: [string, React.ReactNode][] = [
    ["Angajat", `${r.lastName} ${r.firstName} (marca ${r.employeeNo})`],
    ["Tip", showMedical || r.typeKey !== "cm" ? r.typeName : "Absență"],
    ["Perioada", period(r.startDate, r.endDate)],
    ["Zile", daysText(r.days)],
  ];
  if (r.originalEndDate) facts.push(["Perioada inițială", period(r.startDate, r.originalEndDate)]);
  if (r.eventRelation) facts.push(["Rudenie", r.eventRelation]);
  if (r.eventDate) facts.push(["Data evenimentului", formatRo(r.eventDate)]);
  if (showMedical && r.sickSeries) {
    facts.push(["Certificat medical", `${r.sickSeries} ${r.sickNumber}${r.sickCode ? ` · cod ${r.sickCode}` : ""}`]);
    facts.push(["Original", r.sickOriginalReceivedOn ? `primit la ${formatRo(r.sickOriginalReceivedOn)}` : `așteptat până la ${originalDue ? formatRo(originalDue) : "—"}`]);
  }
  if (r.note && showMedical) facts.push(["Observații", r.note]);
  if (r.cancelStatus && r.cancelFrom) facts.push(["Anulare cerută", r.cancelFrom <= r.startDate ? "integral" : `de la ${formatRo(r.cancelFrom)}`]);

  return (
    <div className="max-w-4xl">
      <PageHeader
        title={showMedical || r.typeKey !== "cm" ? r.typeName : "Absență"}
        description={<LeaveStatusBadge status={r.status} cancelStatus={r.cancelStatus} />}
        actions={
          <Link href={back} className="text-sm text-muted-foreground hover:underline">
            ← Înapoi
          </Link>
        }
      />
      {sp.submitted ? (
        <Alert variant="success" className="mb-4">
          {r.status === "approved" ? "Concediul a fost înregistrat." : r.status === "pending_hr" ? "Cererea a fost trimisă la HR." : "Cererea a fost trimisă managerului."}
        </Alert>
      ) : null}
      {sp.warning ? (
        <Alert variant="warning" className="mb-4">
          {sp.warning}
        </Alert>
      ) : null}
      {originalDue && !r.sickOriginalReceivedOn && today > originalDue && showMedical ? (
        <Alert variant="destructive" className="mb-4">
          Originalul certificatului medical trebuia predat la HR până la {formatRo(originalDue)}.
        </Alert>
      ) : null}

      <Card className="mb-6">
        <CardContent className="pt-6">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
            {actor.isHr && r.typeTemplate && r.status !== "rejected" && r.status !== "cancelled" ? (
              <div>
                <dt className="text-xs text-muted-foreground">Document</dt>
                <dd>
                  <Link href={`/app/employees/${r.personId}/documents/new?code=${r.typeTemplate}&c=${r.contractId}&l=${r.id}`} className="font-medium text-primary hover:underline">
                    Generează cererea din model
                  </Link>
                </dd>
              </div>
            ) : null}
            {r.documentId && showMedical ? (
              <div>
                <dt className="text-xs text-muted-foreground">Document justificativ</dt>
                <dd>
                  <DownloadButton href={signedFileUrl(r.documentId, viewer.user.id)} className="mt-1">
                    Descarcă documentul
                  </DownloadButton>
                </dd>
              </div>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      {canDecide ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>{r.cancelStatus ? "Decizie asupra anulării" : "Decizie"}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {step === "pending_manager" && actor.isHr && !own ? <p className="text-sm text-muted-foreground">Cererea este la manager. Ca HR o puteți aproba direct (de exemplu dacă managerul lipsește); pasul rămâne în istoric.</p> : null}
            {ctx ? (
              <div className="grid gap-2 text-sm">
                {ctx.balanceAfter !== null && !r.cancelStatus ? (
                  <p>
                    Sold CO după aprobare: <strong className={ctx.balanceAfter < 0 ? "text-destructive" : undefined}>{ctx.balanceAfter}</strong>
                    {ctx.balanceAfter < 0 ? " (sold negativ – concediu în avans)" : ""}
                  </p>
                ) : null}
                {ctx.away.length ? (
                  <div>
                    <p className="font-medium">Colegi absenți în aceeași perioadă:</p>
                    <ul className="ml-4 list-disc">
                      {ctx.away.map((a, i) => (
                        <li key={i}>
                          {a.name} – {a.typeName}, {period(a.startDate, a.endDate)}
                          {a.status !== "approved" ? " (în așteptare)" : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-muted-foreground">Niciun coleg din echipă nu lipsește în această perioadă.</p>
                )}
              </div>
            ) : null}
            <DecisionForm requestId={r.id} isCancel={Boolean(r.cancelStatus)} />
          </CardContent>
        </Card>
      ) : null}

      {actor.isHr && r.sickSeries && !r.sickOriginalReceivedOn && r.status !== "cancelled" && r.status !== "rejected" ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Originalul certificatului medical</CardTitle>
          </CardHeader>
          <CardContent>
            <OriginalForm requestId={r.id} today={today} />
          </CardContent>
        </Card>
      ) : null}

      {canCancel ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>{own && r.status !== "approved" ? "Retragere" : "Anulare"}</CardTitle>
          </CardHeader>
          <CardContent>
            <CancelForm requestId={r.id} mode={actor.isHr && !own ? "hr" : r.status === "approved" ? "employee" : "withdraw"} earliest={earliestCancel} startDate={r.startDate} endDate={r.endDate} />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Istoric</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-3 text-sm">
            {events.map((e) => (
              <li key={e.id} className="border-l-2 pl-3">
                <div className="font-medium">{LEAVE_ACTION_LABELS[e.action] ?? e.action}</div>
                <div className="text-xs text-muted-foreground">
                  {e.actorName} · {time.format(e.createdAt)}
                </div>
                {e.reason ? <div className="mt-1">{e.reason}</div> : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
