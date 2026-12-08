import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WidgetCard } from "@/components/dashboard/widget-card";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { PERIOD_LABELS, type DashboardPeriod } from "@/lib/dashboard";
import { cn } from "@/lib/utils";
import { leaveActorOf, requireViewer } from "@/lib/viewer";
import { dashboardData, getLayout } from "@/server/dashboard";
import { listStructure } from "@/server/structure";

export const metadata: Metadata = { title: "Panou" };

export default async function AppHome({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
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

  const actor = await leaveActorOf({ ...viewer, companyId: active.companyId });
  const sp = await searchParams;
  const [structure, saved] = await Promise.all([listStructure(active.companyId), getLayout(actor)]);
  const period: DashboardPeriod = sp.period === "month" || sp.period === "year" || sp.period === "last12" ? sp.period : saved.period;
  const layout = { ...saved, period };
  const widgets = await dashboardData(actor, layout);
  const setupDone = [structure.workPoints, structure.departments, structure.teams, structure.costCenters].every((list) => list.some((x) => x.isActive));
  const chip = (on: boolean) => cn("rounded-full border px-3 py-1 text-xs", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted");

  return (
    <>
      <PageHeader
        title="Panou HR"
        description={active.companyName}
        actions={
          <Link href="/app/dashboard/customize" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Personalizează panoul
          </Link>
        }
      />
      {!setupDone ? (
        <Alert variant="warning" className="mb-6">
          Completați structura firmei (puncte de lucru, departamente, echipe, centre de cost) înainte de a adăuga angajați.{" "}
          <Link href="/app/settings/structure" className="font-medium underline">
            Mergi la structură
          </Link>
        </Alert>
      ) : null}
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Perioada">
        {(Object.keys(PERIOD_LABELS) as DashboardPeriod[]).map((p) => (
          <Link key={p} href={`/app?period=${p}`} className={chip(p === period)} aria-current={p === period ? "page" : undefined}>
            {PERIOD_LABELS[p]}
          </Link>
        ))}
      </nav>
      {widgets.length ? (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
          {widgets.map((w) => (
            <WidgetCard key={w.widget.key} def={w.def} chart={w.widget.chart} data={w.data} period={period} />
          ))}
        </div>
      ) : (
        <Alert>
          Nu ați ales niciun element.{" "}
          <Link href="/app/dashboard/customize" className="font-medium underline">
            Personalizați panoul
          </Link>
        </Alert>
      )}
    </>
  );
}
