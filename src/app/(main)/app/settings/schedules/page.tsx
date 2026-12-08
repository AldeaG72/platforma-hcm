import { ActionButton } from "@/components/action-button";
import { ActiveBadge } from "@/components/status-badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SCHEDULE_KIND_LABELS } from "@/lib/personnel-labels";
import { SchedulePatternForm } from "@/components/timesheet/timesheet-actions";
import { formatCycle, WEEKDAY_SHORT } from "@/lib/timesheet";
import { schedulePatternAction } from "../../timesheet/actions";
import { requireCompanyRole } from "@/lib/viewer";
import { getLookups } from "@/server/personnel";
import { setScheduleActiveAction } from "../actions";
import { ScheduleForm } from "./schedule-form";
import { TimesheetCloseForm } from "./close-form";
import { leaveActorOf } from "@/lib/viewer";
import { getTimesheetSetting } from "@/server/timesheet";

export default async function SchedulesPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const [{ schedules }, setting] = await Promise.all([getLookups(viewer.companyId), leaveActorOf(viewer).then(getTimesheetSetting)]);
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Programe de lucru</CardTitle>
          <CardDescription>
            Tipurile de program folosite în firmă: fix (zilele de lucru), ture cu model repetitiv (ciclul și data de start) sau individual (completat lunar în pontaj). Pontajul, condica și calculul
            zilelor de concediu folosesc programul fiecărui angajat.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {schedules.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Denumire</TableHead>
                  <TableHead>Tip</TableHead>
                  <TableHead>Ore</TableHead>
                  <TableHead className="hidden sm:table-cell">Stare</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {schedules.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      {s.name}
                      {s.description ? <div className="text-xs text-muted-foreground">{s.description}</div> : null}
                    </TableCell>
                    <TableCell>
                      {SCHEDULE_KIND_LABELS[s.kind]}
                      {s.startTime && s.endTime ? (
                        <div className="text-xs text-muted-foreground">
                          {s.startTime}–{s.endTime}
                          {s.breakMinutes ? `, pauză ${s.breakMinutes} min` : ""}
                          {s.workDays ? `, ${s.workDays}` : ""}
                        </div>
                      ) : null}
                      <div className="text-xs text-muted-foreground">
                        {s.kind === "fixed"
                          ? `Zile: ${s.weekdays.map((d) => WEEKDAY_SHORT[d - 1]).join(", ")}`
                          : s.kind === "shifts"
                            ? s.cycle?.length
                              ? `Ciclu de ${s.cycle.length} zile din ${s.cycleStart?.split("-").reverse().join(".")}`
                              : "Ciclul turelor nu este completat"
                            : "Completat lunar"}
                      </div>
                      {s.kind !== "individual" ? (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-xs text-primary">Modifică modelul</summary>
                          <div className="mt-2">
                            <SchedulePatternForm action={schedulePatternAction.bind(null, s.id)} kind={s.kind} weekdays={s.weekdays} cycle={formatCycle(s.cycle)} cycleStart={s.cycleStart} />
                          </div>
                        </details>
                      ) : null}
                    </TableCell>
                    <TableCell>{s.hoursPerDay}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <ActiveBadge active={s.isActive} />
                    </TableCell>
                    <TableCell className="text-right">
                      <ActionButton action={setScheduleActiveAction.bind(null, s.id, !s.isActive)}>{s.isActive ? "Dezactivează" : "Activează"}</ActionButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Nu există încă programe de lucru.</p>
          )}
          <ScheduleForm />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Închiderea pontajului</CardTitle>
          <CardDescription>
            După ziua aleasă, managerii nu mai pot modifica pontajul lunii trecute. HR îl poate corecta în continuare și îl validează ca de obicei; validarea pornește luna de salarizare.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TimesheetCloseForm day={setting.managerCloseDay} />
        </CardContent>
      </Card>
    </div>
  );
}
