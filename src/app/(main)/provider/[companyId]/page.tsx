import Link from "next/link";
import { PayrollPanel, PayrollStatusBadge } from "@/components/payroll/payroll-panel";
import { MonthNav } from "@/components/timesheet/timesheet-ui";
import { PageHeader } from "@/components/page-header";
import type { PayrollStatus } from "@/lib/payroll";
import { isValidMonth, shiftMonthKey } from "@/lib/timesheet";
import { auditActor, requireProviderClient } from "@/lib/viewer";
import { todayIso } from "@/server/personnel";
import { payrollMonths, payrollMonthView, type PayrollActor } from "@/server/payroll";
import { providerClients } from "@/server/providers";

export const metadata = { title: "Luna de salarizare – client" };

/** The payroll month of one client company, as the provider sees it. */
export default async function ProviderClientPage({ params, searchParams }: { params: Promise<{ companyId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { companyId } = await params;
  const viewer = await requireProviderClient(companyId);
  const actor: PayrollActor = { audit: await auditActor(viewer), companyId, role: "provider" };
  const sp = await searchParams;
  const [months, clients] = await Promise.all([payrollMonths(actor), providerClients(viewer.user.id, viewer.provider.id)]);
  const month = sp.month && isValidMonth(sp.month) ? sp.month : (months[0]?.month ?? shiftMonthKey(todayIso().slice(0, 7), -1));
  const view = await payrollMonthView(actor, month);
  const name = clients.find((c) => c.id === companyId)?.name ?? "";
  const base = `/provider/${companyId}`;
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title={name}
        description="Descărcați pachetul lunii, încărcați statul pe modelul platformei, apoi fluturașii. HR verifică și aprobă statul."
        actions={
          <>
            <Link href={`${base}/requests`} className="text-sm text-primary hover:underline">
              Solicitări de documente
            </Link>
            <Link href="/provider" className="text-sm text-primary hover:underline">
              Toți clienții
            </Link>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <MonthNav month={month} baseHref={base} />
        <PayrollStatusBadge status={(view.payroll?.status as PayrollStatus) ?? null} />
      </div>
      <PayrollPanel view={view} scope={{ kind: "provider", companyId }} base={base} />
    </div>
  );
}
