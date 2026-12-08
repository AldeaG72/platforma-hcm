import type { Metadata } from "next";
import { SlidersHorizontal } from "lucide-react";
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
  // Numbers on top (one row of indicators), charts below.
  const stats = widgets.filter((w) => w.data.kpi);
  const details = widgets.filter((w) => w.data.list);
  const charts = widgets.filter((w) => w.data.series);
  const setupDone = [structure.workPoints, structure.departments, structure.teams, structure.costCenters].every((list) => list.some((x) => x.isActive));
  return (
    <>
      <PageHeader
        title="Panou HR"
        description={active.companyName}
        actions={
          <>
            <nav className="inline-flex h-9 max-w-full items-center gap-0.5 overflow-x-auto whitespace-nowrap rounded-lg border bg-card p-0.5 shadow-xs" aria-label="Perioada">
              {(Object.keys(PERIOD_LABELS) as DashboardPeriod[]).map((p) => (
                <Link
                  key={p}
                  href={`/app?period=${p}`}
                  aria-current={p === period ? "page" : undefined}
                  className={cn(
                    "inline-flex h-7 items-center rounded-md px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                    p === period && "bg-primary/10 text-primary hover:text-primary",
                  )}
                >
                  {PERIOD_LABELS[p]}
                </Link>
              ))}
            </nav>
            <Link href="/app/dashboard/customize" className={buttonVariants({ variant: "outline" })}>
              <SlidersHorizontal aria-hidden="true" /> Personalizează
            </Link>
          </>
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
      {widgets.length ? (
        <div className="grid gap-6">
          {stats.length ? (
            <section aria-label="Indicatori" className={cn("grid grid-cols-2 items-stretch gap-3 sm:gap-4", stats.length % 3 === 0 ? "lg:grid-cols-3" : "xl:grid-cols-4")}>
              {stats.map((w) => (
                <WidgetCard key={w.widget.key} mode="stat" def={w.def} data={w.data} period={period} />
              ))}
            </section>
          ) : null}
          {details.length ? (
            <section aria-label="De urmărit" className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
              {details.map((w) => (
                <WidgetCard key={w.widget.key} mode="detail" testId={!w.data.kpi} def={w.def} data={w.data} period={period} />
              ))}
            </section>
          ) : null}
          {charts.length ? (
            <section aria-label="Grafice" className="grid items-start gap-4 lg:grid-cols-2">
              {charts.map((w) => (
                <WidgetCard key={w.widget.key} mode="chart" def={w.def} chart={w.widget.chart} data={w.data} period={period} />
              ))}
            </section>
          ) : null}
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
