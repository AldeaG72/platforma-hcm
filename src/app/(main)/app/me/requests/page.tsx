import { LeaveRequestForm } from "@/components/leave/leave-form";
import { AnnualBalanceCard, RequestsTable } from "@/components/leave/leave-ui";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { personBalances, personRequests, requestFormData } from "@/server/leave";
import { todayIso } from "@/server/personnel";

export const metadata = { title: "Cereri" };

export default async function MyRequestsPage() {
  const viewer = await requireCompanyRole(["employee"]);
  const actor = await leaveActorOf(viewer);
  const today = todayIso();
  const year = Number(today.slice(0, 4));
  const [data, requests, balances] = await Promise.all([
    requestFormData(viewer.companyId, viewer.personId!, today),
    personRequests(actor, viewer.personId!),
    personBalances(viewer.companyId, viewer.personId!, year, today),
  ]);
  return (
    <>
      <PageHeader title="Cererile mele" description="Concediile cerute, cu starea fiecăreia. Cererea merge la manager, apoi la HR." />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card id="cerere-noua">
          <CardHeader>
            <CardTitle>Cerere nouă</CardTitle>
          </CardHeader>
          <CardContent>
            <LeaveRequestForm data={data} byHr={false} today={today} />
          </CardContent>
        </Card>
        <div className="grid content-start gap-4">
          {balances
            .filter((b) => b.contract.status !== "terminated")
            .map((b) => (
              <AnnualBalanceCard key={b.contract.id} b={b.annual} />
            ))}
        </div>
      </div>
      <section className="mt-6 grid gap-2">
        <h2 className="font-medium">Toate cererile</h2>
        <RequestsTable rows={requests} showPerson={false} empty="Nu ați trimis încă nicio cerere." />
      </section>
    </>
  );
}
