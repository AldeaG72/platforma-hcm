import Link from "next/link";
import { Plus } from "lucide-react";
import { ResolveCorrectionForm } from "@/components/leave/leave-actions";
import { AbsenceCalendar, period, RequestsTable, TabNav, validMonth, monthBounds } from "@/components/leave/leave-ui";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo } from "@/lib/dates";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { absences, leaveCounts, listCorrections, listLeaveRequests, missingSickOriginals } from "@/server/leave";
import { listCompanyHolidays } from "@/server/holidays";
import { listEmployees, todayIso } from "@/server/personnel";

export const metadata = { title: "Concedii" };

const time = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

/** HR leave screen (SPEC §6.10): requests to approve, all requests, medical originals, calendar, data corrections. */
export default async function LeavePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const actor = await leaveActorOf(viewer);
  const sp = await searchParams;
  const today = todayIso();
  const views = ["pending", "all", "sick", "calendar", "corrections"] as const;
  const view = (views as readonly string[]).includes(sp.view ?? "") ? (sp.view as (typeof views)[number]) : "pending";
  const counts = await leaveCounts(actor, today);
  const tabs = [
    { key: "pending", label: "De aprobat", href: "/app/leave?view=pending", count: counts.pending },
    { key: "all", label: "Toate cererile", href: "/app/leave?view=all" },
    { key: "sick", label: "Certificate medicale", href: "/app/leave?view=sick", count: counts.lateOriginals },
    { key: "calendar", label: "Calendar", href: "/app/leave?view=calendar" },
    { key: "corrections", label: "Corectări de date", href: "/app/leave?view=corrections", count: counts.openCorrections },
  ];

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Concedii"
        description="Cererile angajaților, aprobările, certificatele medicale și calendarul absențelor."
        actions={
          <Link href="/app/leave/new" className={buttonVariants()}>
            <Plus className="size-4" /> Înregistrează concediu
          </Link>
        }
      />
      <TabNav tabs={tabs} current={view} label="Vizualizare concedii" />
      {view === "pending" ? <PendingView actor={actor} /> : null}
      {view === "all" ? <AllView actor={actor} q={sp.q} year={sp.year} today={today} /> : null}
      {view === "sick" ? <SickView actor={actor} today={today} /> : null}
      {view === "calendar" ? <CalendarView actor={actor} companyId={viewer.companyId} month={validMonth(sp.month, today)} today={today} dept={sp.dept || undefined} onlyAway={sp.away === "1"} /> : null}
      {view === "corrections" ? <CorrectionsView actor={actor} /> : null}
    </div>
  );
}

type Actor = Awaited<ReturnType<typeof leaveActorOf>>;

async function PendingView({ actor }: { actor: Actor }) {
  const rows = await listLeaveRequests(actor, { view: "pending" });
  const atHr = rows.filter((r) => r.status === "pending_hr" || r.cancelStatus === "pending_hr");
  const atManager = rows.filter((r) => !atHr.includes(r));
  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <h2 className="font-medium">La HR</h2>
        <RequestsTable rows={atHr} empty="Nicio cerere nu așteaptă aprobarea HR." />
      </section>
      <section className="grid gap-2">
        <h2 className="font-medium">La manager</h2>
        <p className="text-sm text-muted-foreground">Le puteți aproba direct dacă managerul lipsește.</p>
        <RequestsTable rows={atManager} empty="Nicio cerere nu este la manageri." />
      </section>
    </div>
  );
}

async function AllView({ actor, q, year, today }: { actor: Actor; q?: string; year?: string; today: string }) {
  const y = year && /^\d{4}$/.test(year) ? Number(year) : Number(today.slice(0, 4));
  const rows = await listLeaveRequests(actor, { view: "all", q, year: y });
  return (
    <div className="grid gap-3">
      <form className="flex flex-wrap items-end gap-2" action="/app/leave">
        <input type="hidden" name="view" value="all" />
        <label className="grid gap-1 text-sm">
          Caută
          <Input name="q" defaultValue={q} placeholder="Nume sau marcă" className="w-60" />
        </label>
        <label className="grid gap-1 text-sm">
          Anul
          <Input name="year" defaultValue={String(y)} inputMode="numeric" className="w-24" />
        </label>
        <button className={buttonVariants({ variant: "outline" })}>Filtrează</button>
      </form>
      <RequestsTable rows={rows} empty="Nu există cereri pentru filtrul ales." />
    </div>
  );
}

async function SickView({ actor, today }: { actor: Actor; today: string }) {
  const rows = await missingSickOriginals(actor, today);
  if (!rows.length) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">Toate originalele certificatelor medicale au fost predate.</CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Angajat</TableHead>
            <TableHead>Certificat</TableHead>
            <TableHead>Perioada</TableHead>
            <TableHead>Original până la</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell>
                <Link href={`/app/leave/${r.id}`} className="font-medium hover:underline">
                  {r.lastName} {r.firstName}
                </Link>
              </TableCell>
              <TableCell>
                {r.sickSeries} {r.sickNumber}
              </TableCell>
              <TableCell className="whitespace-nowrap">{period(r.startDate, r.endDate)}</TableCell>
              <TableCell>{r.late ? <Badge variant="destructive">Întârziat · {formatRo(r.due)}</Badge> : formatRo(r.due)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

async function CalendarView({ actor, companyId, month, today, dept, onlyAway }: { actor: Actor; companyId: string; month: string; today: string; dept?: string; onlyAway: boolean }) {
  const { from, to } = monthBounds(month);
  const [rows, employees, { holidays }] = await Promise.all([absences(actor, "all", from, to), listEmployees(companyId, { status: "active" }), listCompanyHolidays(companyId, Number(month.slice(0, 4)))]);
  // a person with several contracts is shown under the first one's department
  const staff = employees.map((e) => ({ personId: e.personId, name: e.name, departmentId: e.contracts[0]?.departmentId ?? null, departmentName: e.contracts[0]?.departmentName ?? null }));
  const departments = [...new Map(staff.filter((e) => e.departmentId).map((e) => [e.departmentId!, e.departmentName ?? "—"])).entries()].sort((a, b) => a[1].localeCompare(b[1], "ro"));
  const away = new Set(rows.map((r) => r.personId));
  const people = [
    ...new Map(
      staff
        .filter((e) => (!dept ? true : dept === "none" ? !e.departmentId : e.departmentId === dept))
        .filter((e) => !onlyAway || away.has(e.personId))
        .map((e) => [e.personId, { id: e.personId, name: e.name, note: e.departmentName ?? undefined }]),
    ).values(),
  ];
  const href = `/app/leave?view=calendar${dept ? `&dept=${dept}` : ""}${onlyAway ? "&away=1" : ""}`;
  return (
    <AbsenceCalendar
      people={people}
      rows={rows.map((r) => ({ personId: r.personId, name: `${r.lastName} ${r.firstName}`, startDate: r.startDate, endDate: r.endDate, status: r.status, typeName: r.typeName, typeCode: r.typeCode }))}
      month={month}
      today={today}
      baseHref={href}
      holidays={holidays}
      toolbar={
        <form action="/app/leave" className="ml-auto flex flex-wrap items-center gap-2">
          <input type="hidden" name="view" value="calendar" />
          <input type="hidden" name="month" value={month} />
          <label htmlFor="cal-dept" className="sr-only">
            Departament
          </label>
          <NativeSelect id="cal-dept" name="dept" defaultValue={dept ?? ""} className="h-8 w-auto text-sm">
            <option value="">Toate departamentele</option>
            {departments.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            <option value="none">(fără departament)</option>
          </NativeSelect>
          <label className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" name="away" value="1" defaultChecked={onlyAway} className="size-4" /> Doar cei cu absențe
          </label>
          <Button type="submit" size="sm" variant="outline">
            Aplică
          </Button>
        </form>
      }
    />
  );
}

async function CorrectionsView({ actor }: { actor: Actor }) {
  const rows = await listCorrections(actor);
  if (!rows.length) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">Angajații nu au cerut corectări de date.</CardContent>
      </Card>
    );
  }
  return (
    <div className="grid gap-3">
      {rows.map((c) => (
        <Card key={c.id}>
          <CardContent className="grid gap-3 pt-6 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/app/employees/${c.personId}`} className="font-medium hover:underline">
                {c.lastName} {c.firstName}
              </Link>
              <span className="text-xs text-muted-foreground">{time.format(c.createdAt)}</span>
              <Badge variant={c.status === "open" ? "warning" : c.status === "resolved" ? "success" : "secondary"}>{c.status === "open" ? "Deschisă" : c.status === "resolved" ? "Rezolvată" : "Respinsă"}</Badge>
            </div>
            <p className="whitespace-pre-line">{c.message}</p>
            {c.status === "open" ? (
              <ResolveCorrectionForm id={c.id} />
            ) : c.response ? (
              <p className="text-muted-foreground">
                Răspuns ({c.resolvedByName}): {c.response}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
