import Link from "next/link";
import { PayrollPanel, PayrollStatusBadge } from "@/components/payroll/payroll-panel";
import { MonthNav } from "@/components/timesheet/timesheet-ui";
import { PageHeader } from "@/components/page-header";
import type { PayrollStatus } from "@/lib/payroll";
import { isValidMonth, monthNameRo, shiftMonthKey } from "@/lib/timesheet";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { todayIso } from "@/server/personnel";
import { bankPayments, payrollMonths, payrollMonthView, type PayrollActor } from "@/server/payroll";
import { companyProvider } from "@/server/providers";

export const metadata = { title: "Luna de salarizare" };

/** HR payroll month (SPEC §6.14): package for the provider, statement checks and approval, payslips, bank file. */
export default async function PayrollPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const actor: PayrollActor = { audit: await auditActor(viewer), companyId: viewer.companyId, role: "hr" };
  const sp = await searchParams;
  const months = await payrollMonths(actor);
  const month = sp.month && isValidMonth(sp.month) ? sp.month : shiftMonthKey(todayIso().slice(0, 7), -1); // the month being paid now (audit 2026-12-08)
  const [view, provider] = await Promise.all([payrollMonthView(actor, month), companyProvider(viewer.companyId)]);
  const payments = view.payroll?.status === "approved" ? ((await bankPayments(actor, month)) ?? undefined) : undefined;

  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title="Luna de salarizare"
        description={
          provider
            ? `Furnizor payroll: ${provider.name}. Furnizorul descarcă pachetul lunii, încarcă statul și fluturașii; HR verifică, aprobă și publică.`
            : "Firma nu are încă un furnizor payroll asociat (îl asociază administratorul platformei). HR poate încărca statul și fluturașii direct."
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <MonthNav month={month} baseHref="/app/payroll" />
        <PayrollStatusBadge status={(view.payroll?.status as PayrollStatus) ?? null} />
      </div>
      <PayrollPanel view={view} scope={{ kind: "hr" }} base="/app/payroll" payments={payments} hasProvider={Boolean(provider)} />
      {months.length > 1 ? (
        <p className="text-xs text-muted-foreground">
          Alte luni:{" "}
          {months
            .filter((m) => m.month !== month)
            .slice(0, 12)
            .map((m, i) => (
              <span key={m.id}>
                {i ? " · " : ""}
                <Link href={`/app/payroll?month=${m.month}`} className="text-primary hover:underline">
                  {monthNameRo(m.month)}
                </Link>
              </span>
            ))}
        </p>
      ) : null}
    </div>
  );
}
