import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import { legalHolidays } from "@/lib/holidays";
import { requireViewer } from "@/lib/viewer";
import { listCompanyUsers } from "@/server/companies";
import { listStructure } from "@/server/structure";

export const metadata: Metadata = { title: "Panou" };

export default async function AppHome() {
  const viewer = await requireViewer();
  const active = viewer.activeCompany;
  if (!active) redirect(viewer.user.isPlatformAdmin ? "/admin/companies" : "/account/security");

  if (!active.roles.includes("hr")) {
    return (
      <>
        <PageHeader title={`Bună, ${viewer.user.name.split(" ")[0]}!`} description={active.companyName} />
        <Alert>Contul de angajat (concedii, documente, profil) va fi disponibil în etapele următoare.</Alert>
      </>
    );
  }

  const [structure, users] = await Promise.all([
    listStructure(active.companyId),
    listCompanyUsers({ companyId: active.companyId }, active.companyId),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const year = Number(today.slice(0, 4));
  const nextHoliday = [...legalHolidays(year), ...legalHolidays(year + 1)].find((h) => h.date >= today);
  const counts = [
    { label: "Puncte de lucru", n: structure.workPoints.filter((x) => x.isActive).length },
    { label: "Departamente", n: structure.departments.filter((x) => x.isActive).length },
    { label: "Echipe", n: structure.teams.filter((x) => x.isActive).length },
    { label: "Centre de cost", n: structure.costCenters.filter((x) => x.isActive).length },
  ];
  const setupDone = counts.every((c) => c.n > 0);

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
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {counts.map((c) => (
          <Card key={c.label}>
            <CardHeader className="pb-1">
              <CardDescription>{c.label}</CardDescription>
              <CardTitle className="text-3xl">{c.n}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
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
