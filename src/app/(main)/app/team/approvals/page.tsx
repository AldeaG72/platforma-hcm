import Link from "next/link";
import { DecisionForm } from "@/components/leave/leave-actions";
import { daysText, period } from "@/components/leave/leave-ui";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { decisionContext, pendingForManager } from "@/server/leave";
import { todayIso } from "@/server/personnel";

export const metadata = { title: "De aprobat" };

/** Requests waiting for the manager, with the balance after approval and who else is away (SPEC §6.10). */
export default async function ApprovalsPage() {
  const viewer = await requireCompanyRole(["manager"]);
  const actor = await leaveActorOf(viewer);
  const today = todayIso();
  const rows = await pendingForManager(actor);
  const contexts = await Promise.all(rows.map((r) => decisionContext(actor, r.id, today)));
  return (
    <>
      <PageHeader title="De aprobat" description="După aprobarea dumneavoastră, cererea merge la HR." />
      {rows.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Nu aveți cereri de aprobat.</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {rows.map((r, i) => {
            const ctx = contexts[i];
            return (
              <Card key={r.id}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    <Link href={`/app/leave/${r.id}`} className="hover:underline">
                      {r.lastName} {r.firstName}
                    </Link>
                    <span className="font-normal text-muted-foreground">
                      {r.typeKey === "cm" ? "Concediu medical" : r.typeName} · {period(r.startDate, r.endDate)} · {daysText(r.days)}
                    </span>
                    {r.cancelStatus ? <Badge variant="warning">Cerere de anulare{r.cancelFrom && r.cancelFrom > r.startDate ? ` de la ${r.cancelFrom.split("-").reverse().join(".")}` : ""}</Badge> : null}
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 text-sm">
                  {ctx?.balanceAfter !== null && ctx?.balanceAfter !== undefined && !r.cancelStatus ? (
                    <p>
                      Sold CO după aprobare: <strong className={ctx.balanceAfter < 0 ? "text-destructive" : undefined}>{ctx.balanceAfter}</strong>
                      {ctx.balanceAfter < 0 ? " (sold negativ)" : ""}
                    </p>
                  ) : null}
                  {ctx?.away.length ? (
                    <p>
                      <span className="font-medium">Absenți în aceeași perioadă: </span>
                      {ctx.away.map((a) => `${a.name} (${period(a.startDate, a.endDate)}${a.status !== "approved" ? ", în așteptare" : ""})`).join("; ")}
                    </p>
                  ) : (
                    <p className="text-muted-foreground">Niciun coleg nu lipsește în această perioadă.</p>
                  )}
                  <DecisionForm requestId={r.id} isCancel={Boolean(r.cancelStatus)} compact />
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
