import { addDays, formatRo } from "@/lib/dates";
import { CodeLegend, MonthNav, TimesheetGrid, TimesheetStatusBadge } from "@/components/timesheet/timesheet-ui";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { isValidMonth } from "@/lib/timesheet";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { listCompanyHolidays } from "@/server/holidays";
import { AccessError } from "@/server/leave";
import { todayIso } from "@/server/personnel";
import { getTimesheet } from "@/server/timesheet";

export const metadata = { title: "Ore și absențe" };

/** The manager's view of the timesheet (SPEC §6.11): their people, overtime, night and weekend hours, unexcused absences. */
export default async function TeamHoursPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["manager"]);
  const actor = { ...(await leaveActorOf(viewer)), isHr: false };
  const sp = await searchParams;
  const month = sp.month && isValidMonth(sp.month) ? sp.month : todayIso().slice(0, 7);
  let data;
  try {
    data = await getTimesheet(actor, month);
  } catch (err) {
    if (err instanceof AccessError) data = null;
    else throw err;
  }
  const { holidays } = await listCompanyHolidays(viewer.companyId, Number(month.slice(0, 4)));
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader title="Ore și absențe" description="Pontajul echipei, calculat din program și concediile aprobate. Introduceți orele suplimentare, orele de noapte sau din weekend și absențele nemotivate; HR validează luna." />
      <div className="flex flex-wrap items-center gap-3">
        <MonthNav month={month} baseHref="/app/team/hours" />
        {data ? <TimesheetStatusBadge status={data.sheet.status} /> : null}
        {data?.rows.length ? (
          <a href={`/app/timesheet/export?month=${month}&format=classic`} className={buttonVariants({ variant: "outline", size: "sm", className: "ml-auto" })}>
            Export Excel
          </a>
        ) : null}
      </div>
      {!data ? <Alert>Nu aveți persoane în subordine.</Alert> : null}
      {data?.sheet.status === "validated" ? (
        <Alert>Pontajul lunii a fost validat de HR și nu mai poate fi modificat.</Alert>
      ) : data?.managerClose?.closed ? (
        <Alert>Pontajul lunii s-a închis pe {formatRo(data.managerClose.date)}. Pentru corecturi, contactați HR.</Alert>
      ) : data?.managerClose ? (
        <p className="text-sm text-muted-foreground">Puteți modifica pontajul lunii până pe {formatRo(addDays(data.managerClose.date, -1))} inclusiv.</p>
      ) : null}
      {data ? (
        <>
          <TimesheetGrid rows={data.rows} days={data.days} month={month} isHoliday={new Set(holidays.map((h) => h.date))} editHref={(id) => `/app/timesheet/${month}/${id}`} />
          <p className="text-sm text-muted-foreground">Apăsați pe numele unei persoane pentru a completa orele.</p>
          <CodeLegend />
        </>
      ) : null}
    </div>
  );
}
