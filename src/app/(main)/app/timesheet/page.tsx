import Link from "next/link";
import { ValidateForm } from "@/components/timesheet/timesheet-actions";
import { CodeLegend, MonthNav, TimesheetGrid, TimesheetStatusBadge } from "@/components/timesheet/timesheet-ui";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo } from "@/lib/dates";
import { isValidMonth, monthNameRo } from "@/lib/timesheet";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { listCompanyHolidays } from "@/server/holidays";
import { todayIso } from "@/server/personnel";
import { departmentsOf, getTimesheet, lateCorrections, TIMESHEET_FIELD_LABELS } from "@/server/timesheet";
import { validateAction } from "./actions";
import { DownloadButton } from "@/components/download-button";

export const metadata = { title: "Pontaj" };

const time = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

/** HR timesheet (SPEC §6.11): generated month, entries, validation, exports and meal tickets. */
export default async function TimesheetPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const actor = await leaveActorOf(viewer);
  const sp = await searchParams;
  const month = sp.month && isValidMonth(sp.month) ? sp.month : todayIso().slice(0, 7);
  const departments = await departmentsOf(actor);
  const dept = departments.some((d) => d.id === sp.dept) ? sp.dept : undefined;
  const [{ sheet, rows, days, managerClose }, late, { holidays }] = await Promise.all([getTimesheet(actor, month, { departmentId: dept }), lateCorrections(actor, month), listCompanyHolidays(viewer.companyId, Number(month.slice(0, 4)))]);
  const holidaySet = new Set(holidays.map((h) => h.date));
  const deptQ = dept ? `&dept=${dept}` : "";
  const exp = (format: string, pdf = false) => `/app/timesheet/export?month=${month}&format=${format}${deptQ}${pdf ? "&pdf=1" : ""}`;
  const tickets = rows.filter((r) => r.mealTicketValue);
  const ticketCount = tickets.reduce((s, r) => s + r.totals.mealTickets, 0);
  const ticketValue = Math.round(tickets.reduce((s, r) => s + r.totals.mealTicketsValue, 0) * 100) / 100;
  const warnings = rows.reduce((s, r) => s + r.warnings.length, 0);

  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader title="Pontaj" description="Generat automat din programul de lucru, concediile aprobate, sărbătorile legale, suspendări și datele contractelor. Managerii completează orele și absențele echipei; HR validează luna." />
      <div className="flex flex-wrap items-center gap-3">
        <MonthNav month={month} baseHref="/app/timesheet" extra={deptQ} />
        <TimesheetStatusBadge status={sheet.status} />
        {sheet.status === "validated" && sheet.validatedAt ? (
          <span className="text-xs text-muted-foreground">
            de {sheet.validatedByName} la {time.format(sheet.validatedAt)}
          </span>
        ) : managerClose ? (
          <span className="text-xs text-muted-foreground">{managerClose.closed ? `Închis pentru manageri din ${formatRo(managerClose.date)}` : `Se închide pentru manageri pe ${formatRo(managerClose.date)}`}</span>
        ) : null}
        <form className="ml-auto flex items-end gap-2" action="/app/timesheet">
          <input type="hidden" name="month" value={month} />
          <div className="grid gap-1">
            <Label htmlFor="f-dept" className="text-xs">
              Departament
            </Label>
            <NativeSelect id="f-dept" name="dept" defaultValue={dept ?? ""} className="h-9 min-w-44">
              <option value="">Toată firma</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Filtrează
          </button>
        </form>
      </div>

      <TimesheetGrid rows={rows} days={days} month={month} isHoliday={holidaySet} editHref={(id) => `/app/timesheet/${month}/${id}`} />
      <CodeLegend />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Export</CardTitle>
            <CardDescription>{dept ? "Pentru departamentul ales." : "Pentru toată firma."} Pe angajat: din pagina angajatului (click pe nume).</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <ExportLine label="Pontaj clasic" excel={exp("classic")} pdf={exp("classic", true)} />
            <ExportLine label="Condică de prezență" excel={exp("attendance")} pdf={exp("attendance", true)} />
            <div>
              <DownloadButton href={`${exp("attendance")}&signature=0`}>Condica fără coloana de semnătură (Excel)</DownloadButton>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tichete de masă – {monthNameRo(month)}</CardDescription>
            <CardTitle className="text-2xl">
              {ticketCount} <span className="text-base font-normal text-muted-foreground">tichete · {ticketValue.toLocaleString("ro-RO")} lei</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <p className="text-muted-foreground">Zile efectiv lucrate × valoarea nominală din profilul angajatului ({tickets.length} angajați cu tichete).</p>
            <div>
              <DownloadButton href={exp("meal_tickets")} primary>
                Export pentru furnizorul payroll (Excel)
              </DownloadButton>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Validare</CardTitle>
            <CardDescription>{sheet.status === "validated" ? "Luna este blocată. HR poate face corecturi, cu motiv, din pagina fiecărui angajat." : warnings ? `${warnings} ${warnings === 1 ? "avertizare" : "avertizări"} în pontaj.` : "Verificați pontajul, apoi validați luna."}</CardDescription>
          </CardHeader>
          <CardContent>{sheet.status === "open" ? <ValidateForm action={validateAction.bind(null, month)} /> : null}</CardContent>
        </Card>
      </div>

      {late.length ? (
        <section className="grid gap-2">
          <h2 className="font-medium">Corecturi după validare</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Angajat</TableHead>
                <TableHead>Ziua</TableHead>
                <TableHead>Ce s-a schimbat</TableHead>
                <TableHead>Motiv</TableHead>
                <TableHead>Cine, când</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {late.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Link href={`/app/timesheet/${month}/${c.contractId}`} className="hover:underline">
                      {c.lastName} {c.firstName}
                    </Link>
                  </TableCell>
                  <TableCell>{formatRo(c.date)}</TableCell>
                  <TableCell className="text-xs">
                    {Object.entries(c.changes)
                      .map(([k, v]) => `${TIMESHEET_FIELD_LABELS[k as keyof typeof TIMESHEET_FIELD_LABELS] ?? k}: ${v.old ?? "—"} → ${v.new ?? "—"}`)
                      .join("; ")}
                  </TableCell>
                  <TableCell>{c.reason}</TableCell>
                  <TableCell className="text-xs">
                    {c.byName}, {time.format(c.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}
    </div>
  );
}

function ExportLine({ label, excel, pdf }: { label: string; excel: string; pdf: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span>{label}</span>
      <span className="flex gap-2">
        <a href={excel} className={buttonVariants({ variant: "outline", size: "sm" })}>
          Excel
        </a>
        <a href={pdf} className={buttonVariants({ variant: "outline", size: "sm" })}>
          PDF
        </a>
      </span>
    </div>
  );
}
