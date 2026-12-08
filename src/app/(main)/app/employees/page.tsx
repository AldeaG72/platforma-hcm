import Link from "next/link";
import { Download, Plus, Search, Upload } from "lucide-react";
import { EmployeesTable, type EmployeeRow } from "@/components/employees/employees-table";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatRo } from "@/lib/dates";
import { CONTRACT_STATUS_LABELS } from "@/lib/personnel-labels";
import { cn } from "@/lib/utils";
import { requireCompanyRole } from "@/lib/viewer";
import { listEmployees, todayIso } from "@/server/personnel";

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const viewer = await requireCompanyRole(["hr"]);
  const sp = await searchParams;
  const status =
    sp.status === "terminated" || sp.status === "all" ? sp.status : "active";
  const employees = await listEmployees(viewer.companyId, { q: sp.q, departmentId: sp.dept || undefined, status });
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));

  const rows: EmployeeRow[] = employees.map(({ contracts: all, ...e }) => {
    const contracts = status === "active" ? all.filter((c) => c.status !== "terminated") : all;
    const rehired = all.some((c) => c.status === "terminated") && all.some((c) => c.status !== "terminated");
    const first = contracts[0];
    const probation = contracts.find((c) => c.status !== "terminated" && c.probationEndDate && c.probationEndDate >= today)?.probationEndDate ?? null;
    const st: EmployeeRow["status"] = !contracts.length
      ? "none"
      : contracts.some((c) => c.status === "active")
        ? "active"
        : contracts.some((c) => c.status === "suspended")
          ? "suspended"
          : "terminated";
    const badges: EmployeeRow["badges"] = [];
    if (e.foreign) badges.push({ label: "Străin", tone: "outline" });
    if (rehired) badges.push({ label: "Reangajat", tone: "outline" });
    if (contracts.length > 1) badges.push({ label: `${contracts.length} contracte`, tone: "outline" });
    if (st === "active" && contracts.some((c) => c.status === "suspended")) badges.push({ label: CONTRACT_STATUS_LABELS.suspended, tone: "warning" });
    if (probation) badges.push({ label: "În probă", tone: "info" });
    return {
      personId: e.personId,
      name: e.name,
      employeeNo: contracts.map((c) => c.employeeNo).join(", "),
      jobTitle: contracts.map((c) => c.jobTitle).join(" / "),
      departments: [...new Set(contracts.map((c) => c.departmentName).filter((x): x is string => Boolean(x)))],
      managers: [...new Set(contracts.map((c) => c.managerName).filter((x): x is string => Boolean(x)))],
      startDate: first?.startDate ?? null,
      startLabel: first?.startDate ? formatRo(first.startDate) : "—",
      seniorityYears: first?.startDate ? Math.max(0, thisYear - Number(first.startDate.slice(0, 4)) - (today.slice(5) < first.startDate.slice(5) ? 1 : 0)) : null,
      probationEnd: probation,
      probationLabel: probation ? formatRo(probation) : "—",
      status: st,
      badges,
    };
  });

  const tab = (s: "active" | "terminated" | "all", label: string) => {
    const params = new URLSearchParams();
    if (sp.q) params.set("q", sp.q);
    if (s !== "active") params.set("status", s);
    const qs = params.toString();
    return (
      <Link
        href={`/app/employees${qs ? `?${qs}` : ""}`}
        aria-current={status === s ? "page" : undefined}
        className={cn(
          "inline-flex h-7 items-center rounded-md px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
          status === s && "bg-card text-foreground shadow-xs",
        )}
      >
        {label}
      </Link>
    );
  };

  return (
    <>
      <PageHeader
        title="Angajați"
        description="Fișele de personal ale firmei, cu contractele lor."
        actions={
          <>
            <Link href="/app/employees/export" className={buttonVariants({ variant: "outline" })} prefetch={false}>
              <Download aria-hidden="true" /> <span className="hidden sm:inline">Export Excel</span>
            </Link>
            <Link href="/app/employees/import" className={buttonVariants({ variant: "outline" })}>
              <Upload aria-hidden="true" /> <span className="hidden sm:inline">Import Excel</span>
            </Link>
            <Link href="/app/employees/new" className={buttonVariants()}>
              <Plus aria-hidden="true" /> Angajat nou
            </Link>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav className="inline-flex h-9 w-fit items-center gap-0.5 rounded-lg bg-muted p-1" aria-label="Stare">
          {tab("active", "Activi")}
          {tab("terminated", "Plecați")}
          {tab("all", "Toți")}
        </nav>
        <form className="flex w-full items-center gap-2 sm:w-auto" role="search">
          {status !== "active" ? <input type="hidden" name="status" value={status} /> : null}
          <label htmlFor="q" className="sr-only">
            Caută
          </label>
          <div className="relative flex-1 sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="q" name="q" defaultValue={sp.q} placeholder="Nume, CNP sau marcă" className="pl-8" />
          </div>
          <button type="submit" className={buttonVariants({ variant: "secondary" })}>
            Filtrează
          </button>
        </form>
      </div>
      <EmployeesTable
        key={`${status}-${sp.q ?? ""}`}
        rows={rows}
        total={rows.length}
        emptyText={sp.q ? "Niciun angajat nu corespunde căutării." : "Nu există încă angajați. Adăugați primul angajat sau importați un fișier Excel."}
      />
    </>
  );
}
