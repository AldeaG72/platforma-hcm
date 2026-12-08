import Link from "next/link";
import { Plus } from "lucide-react";
import { AnnualBalanceCard, daysText, period, RequestsTable } from "@/components/leave/leave-ui";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { personBalances, personRequests } from "@/server/leave";
import { myAckDocuments } from "@/server/acknowledgements";
import { Alert } from "@/components/ui/alert";
import { todayIso } from "@/server/personnel";
import { companyCelebrations } from "@/server/celebrations";
import { CelebrationsCard } from "@/components/celebrations-card";

export const metadata = { title: "Acasă" };

export default async function MeHome() {
  const viewer = await requireCompanyRole(["employee"]);
  const actor = await leaveActorOf(viewer);
  const today = todayIso();
  const year = Number(today.slice(0, 4));
  const [balances, requests, acks, celebrations] = await Promise.all([personBalances(viewer.companyId, viewer.personId!, year, today), personRequests(actor, viewer.personId!), myAckDocuments(actor), companyCelebrations(actor, today, 14)]);
  const toRead = acks.filter((a) => a.status !== "confirmed");
  const waiting = requests.filter((r) => r.status === "pending_manager" || r.status === "pending_hr" || r.cancelStatus);
  const upcoming = requests.filter((r) => r.status === "approved" && r.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const current = balances.filter((b) => b.contract.status !== "terminated");
  return (
    <>
      <PageHeader
        title={`Bună, ${viewer.user.name.split(" ")[0]}!`}
        description={viewer.activeCompany?.companyName}
        actions={
          <Link href="/app/me/requests#cerere-noua" className={buttonVariants()}>
            <Plus className="size-4" /> Cerere de concediu
          </Link>
        }
      />
      {toRead.length ? (
        <Alert variant="warning" className="mb-4">
          Aveți {toRead.length === 1 ? "un document" : `${toRead.length} documente`} de luat la cunoștință: {toRead.map((a) => a.title).join(", ")}.{" "}
          <Link href="/app/me/documents" className="font-medium underline">
            Citește
          </Link>
        </Alert>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        {current.map((b) => (
          <AnnualBalanceCard key={b.contract.id} b={b.annual} title={current.length > 1 ? `Concediu de odihnă ${year} · marca ${b.contract.employeeNo}` : undefined} />
        ))}
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Următoarele concedii aprobate</CardDescription>
            <CardTitle>{upcoming.length ? period(upcoming[0].startDate, upcoming[0].endDate) : "Niciun concediu planificat"}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <ul className="grid gap-1">
              {upcoming.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <Link href={`/app/leave/${r.id}`} className="hover:underline">
                    {r.typeName}: {period(r.startDate, r.endDate)} ({daysText(r.days)})
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      {celebrations.length ? <CelebrationsCard items={celebrations} today={today} className="mt-4" /> : null}
      <section className="mt-6 grid gap-2">
        <h2 className="font-medium">Cereri în așteptare</h2>
        <RequestsTable rows={waiting} showPerson={false} empty="Nu aveți cereri în așteptare." />
      </section>
    </>
  );
}
