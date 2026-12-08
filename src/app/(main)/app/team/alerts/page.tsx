import Link from "next/link";
import { AlertList } from "@/components/alerts/alert-list";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { managerAlerts } from "@/server/alerts";
import { pendingForManager } from "@/server/leave";
import { todayIso } from "@/server/personnel";

export const metadata = { title: "Alertele echipei" };

/** Alerts for the manager (SPEC §6.20): only about themselves and their people, by the manager visibility rules. */
export default async function TeamAlertsPage() {
  const viewer = await requireCompanyRole(["manager"]);
  const actor = await leaveActorOf(viewer);
  const today = todayIso();
  const [alerts, pending] = await Promise.all([managerAlerts(actor, today), pendingForManager(actor)]);
  return (
    <>
      <PageHeader title="Alerte" description="Alertele dvs. și ale oamenilor din subordine: perioade de probă și contracte care se încheie, documente cu termen, acte adiționale, documente neconfirmate și solduri de concediu. Datele sensibile apar doar dacă HR le-a permis." />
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
      <AlertList alerts={alerts} empty="Nicio alertă pentru dvs. sau echipa dvs." />
    </>
  );
}
