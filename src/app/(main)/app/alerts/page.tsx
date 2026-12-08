import Link from "next/link";
import { AlertList } from "@/components/alerts/alert-list";
import { PageHeader } from "@/components/page-header";
import { ALERT_KIND_LABELS, alertCounts, daysText, type AlertKind } from "@/lib/alerts";
import { cn } from "@/lib/utils";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { getAlertSettings, hrAlerts } from "@/server/alerts";

export const metadata = { title: "Alerte" };

/** The single alerts screen for HR (SPEC §6.20). */
export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const sp = await searchParams;
  const all = await hrAlerts(await leaveActorOf(viewer));
  const id = (await getAlertSettings(viewer.companyId)).days.identity;
  const kind = sp.kind && sp.kind in ALERT_KIND_LABELS ? (sp.kind as AlertKind) : null;
  const shown = kind ? all.filter((a) => a.kind === kind) : all;
  const counts = alertCounts(all);
  const kinds = (Object.keys(ALERT_KIND_LABELS) as AlertKind[]).map((k) => ({ k, n: all.filter((a) => a.kind === k).length })).filter((x) => x.n > 0);
  const chip = (active: boolean) => cn("rounded-full border px-3 py-1 text-xs", active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted");
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title="Alerte"
        description={`${counts.total} ${counts.total === 1 ? "alertă" : "alerte"}: ${counts.danger} depășite, ${counts.warning} urgente. Actele și permisele apar cu ${daysText(id.notice)} înainte de expirare și devin urgente cu ${daysText(id.urgent)} înainte. O alertă dispare când datele sunt actualizate.`}
      />
      <p className="-mt-2 text-sm">
        <Link href="/app/settings/alerts" className="text-primary hover:underline">
          Modificați pragurile alertelor
        </Link>
      </p>
      {kinds.length > 1 ? (
        <nav className="flex flex-wrap gap-2" aria-label="Filtru tip alertă">
          <Link href="/app/alerts" className={chip(!kind)}>
            Toate ({counts.total})
          </Link>
          {kinds.map(({ k, n }) => (
            <Link key={k} href={`/app/alerts?kind=${k}`} className={chip(kind === k)}>
              {ALERT_KIND_LABELS[k]} ({n})
            </Link>
          ))}
        </nav>
      ) : null}
      <AlertList alerts={shown} empty="Nu există alerte. Totul este în ordine." />
    </div>
  );
}
