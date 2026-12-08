import Link from "next/link";
import { AlertList } from "@/components/alerts/alert-list";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { managerAlerts } from "@/server/alerts";
import { pendingForManager } from "@/server/leave";
import { todayIso } from "@/server/personnel";

export const metadata = { title: "Alertele echipei" };

/** Alerts filtered for the manager (SPEC §6.20): only the team, no identity documents, salaries or medical details. */
export default async function TeamAlertsPage() {
  const viewer = await requireCompanyRole(["manager"]);
  const actor = await leaveActorOf(viewer);
  const today = todayIso();
  const [alerts, pending] = await Promise.all([managerAlerts(actor, today), pendingForManager(actor)]);
  return (
    <>
      <PageHeader title="Alerte" description="Perioade de probă și contracte care se încheie, documente cu termen și documente de luat la cunoștință neconfirmate în echipă." />
      {pending.length ? (
        <Card className="mb-4">
          <CardContent className="pt-6 text-sm">
            Aveți <strong>{pending.length}</strong> {pending.length === 1 ? "cerere" : "cereri"} de aprobat.{" "}
            <Link href="/app/team/approvals" className="font-medium text-primary hover:underline">
              Vezi cererile
            </Link>
          </CardContent>
        </Card>
      ) : null}
      <AlertList alerts={alerts} empty="Nicio alertă pentru echipa dvs." />
    </>
  );
}
