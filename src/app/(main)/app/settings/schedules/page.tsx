import { ActionButton } from "@/components/action-button";
import { ActiveBadge } from "@/components/status-badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SCHEDULE_KIND_LABELS } from "@/lib/personnel-labels";
import { requireCompanyRole } from "@/lib/viewer";
import { getLookups } from "@/server/personnel";
import { setScheduleActiveAction } from "../actions";
import { ScheduleForm } from "./schedule-form";

export default async function SchedulesPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const { schedules } = await getLookups(viewer.companyId);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Programe de lucru</CardTitle>
        <CardDescription>
          Tipurile de program folosite în firmă: fix, ture cu model repetitiv sau individual (completat lunar). Modelul detaliat al turelor se configurează la pontaj (etapa 5).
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
  );
}
