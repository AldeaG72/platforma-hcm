import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import { legalHolidays } from "@/lib/holidays";
import { leaveActorOf, requireViewer } from "@/lib/viewer";
import { requestCounts } from "@/server/document-requests";
import { leaveCounts } from "@/server/leave";
import { latestPayrollMonths } from "@/server/payroll";
import { PAYROLL_STATUS_LABELS } from "@/lib/payroll";
import { timesheetStatus } from "@/server/timesheet";
import { monthNameRo, shiftMonthKey } from "@/lib/timesheet";
import { listCompanyUsers } from "@/server/companies";
import { listEmployees, upcomingExpiries } from "@/server/personnel";
import { listStructure } from "@/server/structure";

export const metadata: Metadata = { title: "Panou" };

export default async function AppHome() {
  const viewer = await requireViewer();
  const active = viewer.activeCompany;
  if (!active) redirect(viewer.provider ? "/provider" : viewer.user.isPlatformAdmin ? "/admin/companies" : "/account/security");

  if (!active.roles.includes("hr")) {
    if (active.roles.includes("employee") && viewer.personId) redirect("/app/me");
    if (active.roles.includes("manager")) redirect("/app/team/approvals");
    return (
      <>
        <PageHeader title={`Bună, ${viewer.user.name.split(" ")[0]}!`} description={active.companyName} />
        <Alert>Contul dumneavoastră nu este încă legat de o fișă de angajat. Contactați departamentul HR.</Alert>
      </>
    );
  }

  const [structure, users, employees, expiries] = await Promise.all([
    listStructure(active.companyId),
    listCompanyUsers({ companyId: active.companyId }, active.companyId),
    listEmployees(active.companyId, { status: "active" }),
    upcomingExpiries(active.companyId),
  ]);
  const actor = await leaveActorOf({ ...viewer, companyId: active.companyId });
  const leave = await leaveCounts(actor);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const prevMonth = shiftMonthKey(thisMonth, -1);
  const [sheetPrev, sheetNow, reqs, payrollLatest] = await Promise.all([timesheetStatus(actor, prevMonth), timesheetStatus(actor, thisMonth), requestCounts(active.companyId), latestPayrollMonths([active.companyId])]);
  const payroll = payrollLatest.get(active.companyId) ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const year = Number(today.slice(0, 4));
  const nextHoliday = [...legalHolidays(year), ...legalHolidays(year + 1)].find((h) => h.date >= today);
  const counts = [
    { label: "Angajați activi", n: employees.length, href: "/app/employees" },
    { label: "Puncte de lucru", n: structure.workPoints.filter((x) => x.isActive).length },
    { label: "Departamente", n: structure.departments.filter((x) => x.isActive).length },
    { label: "Echipe", n: structure.teams.filter((x) => x.isActive).length },
    { label: "Centre de cost", n: structure.costCenters.filter((x) => x.isActive).length },
  ];
  const setupDone = counts.slice(1).every((c) => c.n > 0);

  return (
    <>
      <PageHeader title="Panou HR" description={active.companyName} />
      {!setupDone ? (
        <Alert variant="warning" className="mb-6">
          Completați structura firmei (puncte de lucru, departamente, echipe, centre de cost) înainte de a adăuga angajați.{" "}
          <Link href="/app/settings/structure" className="font-medium underline">
            Mergi la structură
          </Link>
        </Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {counts.map((c) => (
          <Card key={c.label}>
            <CardHeader className="pb-1">
              <CardDescription>{c.label}</CardDescription>
              <CardTitle className="text-3xl">
                {"href" in c ? (
                  <Link href={c.href as string} className="hover:underline">
                    {c.n}
                  </Link>
                ) : (
                  c.n
                )}
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {[
          { month: prevMonth, status: sheetPrev },
          { month: thisMonth, status: sheetNow },
        ].map((t) => (
          <Card key={t.month}>
            <CardHeader className="pb-1">
              <CardDescription>Pontaj {monthNameRo(t.month)}</CardDescription>
              <CardTitle className="text-xl">
                <Link href={`/app/timesheet?month=${t.month}`} className="hover:underline">
                  {t.status === "validated" ? "Validat" : "Nevalidat"}
                </Link>
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>{payroll ? `Salarizare ${monthNameRo(payroll.month)}` : "Luna de salarizare"}</CardDescription>
            <CardTitle className="text-xl">
              <Link href={payroll ? `/app/payroll?month=${payroll.month}` : "/app/payroll"} className="hover:underline">
                {payroll ? PAYROLL_STATUS_LABELS[payroll.status] : "Neîncepută"}
              </Link>
            </CardTitle>
          </CardHeader>
        </Card>
        {[
          { label: "Solicitări noi de documente", n: reqs.new, href: "/app/requests" },
          { label: "Documente de verificat (furnizor)", n: reqs.toCheck, href: "/app/requests" },
          { label: "Documente de semnat", n: reqs.toSign, href: "/app/requests" },
        ].map((c) => (
          <Card key={c.label}>
            <CardHeader className="pb-1">
              <CardDescription>{c.label}</CardDescription>
              <CardTitle className="text-3xl">
                <Link href={c.href} className="hover:underline">
                  {c.n}
                </Link>
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {[
          { label: "Cereri de concediu de aprobat", n: leave.pending, href: "/app/leave?view=pending" },
          { label: "Originale CM întârziate", n: leave.lateOriginals, href: "/app/leave?view=sick" },
          { label: "Corectări de date cerute", n: leave.openCorrections, href: "/app/leave?view=corrections" },
        ].map((c) => (
          <Card key={c.label}>
            <CardHeader className="pb-1">
              <CardDescription>{c.label}</CardDescription>
              <CardTitle className="text-3xl">
                <Link href={c.href} className="hover:underline">
                  {c.n}
                </Link>
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Expirări în următoarele 60 de zile</CardTitle>
          <CardDescription>Perioade de probă, contracte pe durată determinată, acte de identitate, permise și documente cu dată de expirare.</CardDescription>
        </CardHeader>
        <CardContent>
          {expiries.length ? (
            <ul className="grid gap-1 text-sm">
              {expiries.slice(0, 15).map((e, i) => (
                <li key={i}>
                  <span className="font-medium">{formatRo(e.date)}</span> –{" "}
                  <Link href={`/app/employees/${e.personId}`} className="hover:underline">
                    {e.name}
                  </Link>
                  : {e.what}
                </li>
              ))}
              {expiries.length > 15 ? <li className="text-muted-foreground">și încă {expiries.length - 15}…</li> : null}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nimic nu expiră în următoarele 60 de zile.</p>
          )}
        </CardContent>
      </Card>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Următoarea sărbătoare legală</CardTitle>
          </CardHeader>
          <CardContent>
            {nextHoliday ? (
              <p>
                <span className="font-medium">{formatRo(nextHoliday.date)}</span> – {nextHoliday.name}
              </p>
            ) : null}
            <Link href="/app/settings/holidays" className="mt-2 inline-block text-sm text-primary hover:underline">
              Vezi calendarul
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Echipa HR</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-1 text-sm">
              {users
                .filter((u) => u.roles.includes("hr"))
                .map((u) => (
                  <li key={u.userId}>
                    {u.name} <span className="text-muted-foreground">· {u.email}</span>
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <p className="mt-8 text-sm text-muted-foreground">
        Panoul complet (angajați activi, fluctuație, absențe, alerte, grafice personalizabile) se construiește în etapa 7.
      </p>
    </>
  );
}
