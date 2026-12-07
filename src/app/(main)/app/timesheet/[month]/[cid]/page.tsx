import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { MonthForm, type FormDay } from "@/components/timesheet/month-form";
import { TimesheetStatusBadge } from "@/components/timesheet/timesheet-ui";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo, weekday, weekdayRo } from "@/lib/dates";
import { cellText, isValidMonth, monthNameRo, shiftMonthKey, TIMESHEET_CODES } from "@/lib/timesheet";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { AccessError } from "@/server/leave";
import { getContractMonth, TIMESHEET_FIELD_LABELS } from "@/server/timesheet";
import { saveMonthAction } from "../../actions";

export const metadata = { title: "Pontajul angajatului" };

const time = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : v === "" ? "lucrat" : String(v));

/** One contract's month: HR edits everything; the manager the fields they may enter (SPEC §6.11). */
export default async function ContractMonthPage({ params }: { params: Promise<{ month: string; cid: string }> }) {
  const { month, cid } = await params;
  if (!isValidMonth(month) || !/^[0-9a-f-]{36}$/i.test(cid)) notFound();
  const viewer = await requireCompanyRole(["hr", "manager"]);
  const actor = await leaveActorOf(viewer);
  let data;
  try {
    data = await getContractMonth(actor, month, cid);
  } catch (err) {
    if (err instanceof AccessError) notFound();
    throw err;
  }
  if (!data) notFound();
  const { sheet, row, raw, history, canEdit, fields } = data;
  const back = actor.isHr ? `/app/timesheet?month=${month}` : `/app/team/hours?month=${month}`;
  const days: FormDay[] = raw.map(({ row: r, effective: e }) => {
    const wd = weekday(r.date);
    const generated = r.autoCode ? `${r.autoCode} – ${TIMESHEET_CODES[r.autoCode] ?? ""}` : Number(r.plannedHours) > 0 ? `${Number(r.plannedHours)} h${r.autoStart && r.autoEnd ? ` (${r.autoStart}–${r.autoEnd})` : ""}` : "liber";
    return {
      day: Number(r.date.slice(8, 10)),
      date: r.date,
      label: weekdayRo(r.date),
      weekend: wd === 0 || wd === 6,
      employed: r.employed,
      generated,
      effective: cellText(e) || "—",
      raw: {
        code: r.code,
        workedHours: r.workedHours === null ? null : Number(r.workedHours),
        startTime: r.startTime,
        endTime: r.endTime,
        nightHours: r.nightHours === null ? null : Number(r.nightHours),
        weekendHolidayHours: r.weekendHolidayHours === null ? null : Number(r.weekendHolidayHours),
        overtimeHours: Number(r.overtimeHours),
        overtimeMode: r.overtimeMode,
        planHours: r.planHours === null ? null : Number(r.planHours),
        planStart: r.planStart,
        planEnd: r.planEnd,
        note: r.note,
      },
    };
  });
  const t = row.totals;
  const exp = (format: string, pdf = false) => `/app/timesheet/export?month=${month}&format=${format}&contract=${cid}${pdf ? "&pdf=1" : ""}`;
  return (
    <div className="grid min-w-0 gap-4">
      <Link href={back} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Înapoi la pontaj
      </Link>
      <PageHeader
        title={row.name}
        description={`Marca ${row.employeeNo} · ${row.jobTitle}${row.departmentName ? ` · ${row.departmentName}` : ""} · pontaj ${monthNameRo(month)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={`/app/timesheet/${shiftMonthKey(month, -1)}/${cid}`} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Luna anterioară">
              ‹
            </Link>
            <Link href={`/app/timesheet/${shiftMonthKey(month, 1)}/${cid}`} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Luna următoare">
              ›
            </Link>
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <TimesheetStatusBadge status={sheet.status} />
        <span className="text-sm text-muted-foreground">
          {t.workedHours} ore în {t.workedDays} zile lucrate din {t.normDays}
          {Object.entries(t.codes).length ? ` · ${Object.entries(t.codes).map(([k, v]) => `${k} ${v}`).join(", ")}` : ""}
          {t.overtimePaid + t.overtimeTimeOff ? ` · ${t.overtimePaid + t.overtimeTimeOff} ore suplimentare` : ""}
          {row.mealTicketValue ? ` · ${t.mealTickets} tichete` : ""}
        </span>
        <span className="ml-auto flex flex-wrap gap-2 text-sm">
          <a href={exp("attendance")} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Condică (Excel)
          </a>
          <a href={exp("attendance", true)} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Condică (PDF)
          </a>
          <a href={exp("classic")} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Pontaj (Excel)
          </a>
        </span>
      </div>
      {row.warnings.map((w) => (
        <Alert key={w} variant="destructive">
          {w}
        </Alert>
      ))}
      {!canEdit ? <Alert>Pontajul lunii a fost validat de HR. Pentru corecturi, contactați departamentul HR.</Alert> : null}
      {sheet.status === "validated" && canEdit ? <Alert>Pontajul lunii este validat: orice modificare este o corectură și cere un motiv.</Alert> : null}
      {canEdit ? (
        <MonthForm action={saveMonthAction.bind(null, month, cid)} days={days} fields={fields} individual={row.scheduleKind === "individual"} locked={sheet.status === "validated"} isHr={actor.isHr} />
      ) : (
        <Card>
          <CardContent className="pt-6 text-sm">
            <ul className="grid gap-1">
              {days
                .filter((d) => d.employed)
                .map((d) => (
                  <li key={d.date}>
                    {formatRo(d.date)} ({d.label}): {d.effective}
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Istoric modificări</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ziua</TableHead>
                  <TableHead>Ce s-a schimbat</TableHead>
                  <TableHead>Cine</TableHead>
                  <TableHead>Când</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((h) => (
                  <TableRow key={h.id}>
                    <TableCell>{formatRo(h.date)}</TableCell>
                    <TableCell className="text-xs">
                      {Object.entries(h.changes)
                        .map(([k, v]) => `${TIMESHEET_FIELD_LABELS[k as keyof typeof TIMESHEET_FIELD_LABELS] ?? k}: ${show(v.old)} → ${show(v.new)}`)
                        .join("; ")}
                      {h.afterValidation ? <div className="text-destructive">Corectură după validare: {h.reason}</div> : null}
                    </TableCell>
                    <TableCell className="text-xs">
                      {h.byName} ({h.byRole === "hr" ? "HR" : "manager"})
                    </TableCell>
                    <TableCell className="text-xs">{time.format(h.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Nicio modificare manuală. Pontajul este cel calculat automat.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
