import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addDays, formatRo, weekday } from "@/lib/dates";
import { LEAVE_STATUS_LABELS } from "@/lib/leave";
import { cn } from "@/lib/utils";

// Shared pieces of the leave screens (HR, manager and employee).

type Status = keyof typeof LEAVE_STATUS_LABELS;
const STATUS_VARIANT: Record<Status, "success" | "warning" | "destructive" | "secondary"> = {
  pending_manager: "warning",
  pending_hr: "warning",
  approved: "success",
  rejected: "destructive",
  cancelled: "secondary",
};

export function LeaveStatusBadge({ status, cancelStatus }: { status: Status; cancelStatus?: string | null }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge variant={STATUS_VARIANT[status]}>{LEAVE_STATUS_LABELS[status]}</Badge>
      {cancelStatus ? <Badge variant="warning">Anulare {cancelStatus === "pending_manager" ? "la manager" : "la HR"}</Badge> : null}
    </span>
  );
}

export const period = (from: string, to: string) => (from === to ? formatRo(from) : `${formatRo(from)} – ${formatRo(to)}`);
export const daysText = (n: number) => `${n} ${n === 1 ? "zi" : "zile"}`;

export type RequestRow = {
  id: string;
  startDate: string;
  endDate: string;
  days: number;
  status: Status;
  cancelStatus: string | null;
  typeName: string;
  lastName?: string;
  firstName?: string;
  employeeNo?: string;
  originalEndDate?: string | null;
};

/** List of requests; each row opens the request page. */
export function RequestsTable({ rows, showPerson = true, empty }: { rows: RequestRow[]; showPerson?: boolean; empty: string }) {
  if (!rows.length) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">{empty}</CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            {showPerson ? <TableHead>Angajat</TableHead> : null}
            <TableHead>Tip</TableHead>
            <TableHead>Perioada</TableHead>
            <TableHead className="hidden sm:table-cell">Zile</TableHead>
            <TableHead>Stare</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              {showPerson ? (
                <TableCell>
                  <Link href={`/app/leave/${r.id}`} className="font-medium hover:underline">
                    {r.lastName} {r.firstName}
                  </Link>
                  {r.employeeNo ? <div className="text-xs text-muted-foreground">Marca {r.employeeNo}</div> : null}
                </TableCell>
              ) : null}
              <TableCell>
                {showPerson ? (
                  r.typeName
                ) : (
                  <Link href={`/app/leave/${r.id}`} className="font-medium hover:underline">
                    {r.typeName}
                  </Link>
                )}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {period(r.startDate, r.endDate)}
                {r.originalEndDate ? <div className="text-xs text-muted-foreground">inițial până la {formatRo(r.originalEndDate)}</div> : null}
              </TableCell>
              <TableCell className="hidden sm:table-cell">{r.days}</TableCell>
              <TableCell>
                <LeaveStatusBadge status={r.status} cancelStatus={r.cancelStatus} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

export type AnnualView = {
  year: number;
  right: number;
  accrued: number;
  carryover: number;
  carryoverExpiresOn: string | null;
  carryoverExpired: number;
  taken: number;
  planned: number;
  pending: number;
  remainingYear: number;
  availableToday: number;
};

/** The annual-leave balance as a few numbers. */
export function AnnualBalanceCard({ b, title, footer }: { b: AnnualView; title?: string; footer?: React.ReactNode }) {
  const negative = b.availableToday < 0;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{title ?? `Concediu de odihnă ${b.year}`}</CardDescription>
        <CardTitle className={cn("text-3xl", negative && "text-destructive")}>
          {b.availableToday} <span className="text-base font-normal text-muted-foreground">zile disponibile azi</span>
        </CardTitle>
        {negative ? <p className="text-sm text-destructive">Sold negativ: ați luat în avans {daysText(-b.availableToday)}.</p> : null}
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
          <Fact label="Drept pe an" value={b.right} />
          <Fact label="Acumulat până azi" value={b.accrued} />
          <Fact label="Reportat din anul trecut" value={b.carryover} hint={b.carryoverExpiresOn && b.carryover ? `valabil până la ${formatRo(b.carryoverExpiresOn)}` : undefined} />
          <Fact label="Efectuat" value={b.taken} />
          <Fact label="Planificat (aprobat)" value={b.planned} />
          <Fact label="În așteptare" value={b.pending} />
          <Fact label="Rămas pe tot anul" value={b.remainingYear} />
          {b.carryoverExpired ? <Fact label="Reportat pierdut" value={b.carryoverExpired} /> : null}
        </dl>
        {footer}
      </CardContent>
    </Card>
  );
}

function Fact({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">
        {value}
        {hint ? <span className="block text-xs font-normal text-muted-foreground">{hint}</span> : null}
      </dd>
    </div>
  );
}

export function TabNav({ tabs, current, label }: { tabs: { href: string; label: string; key: string; count?: number }[]; current: string; label: string }) {
  return (
    <nav className="mb-4 flex gap-1 overflow-x-auto border-b" aria-label={label}>
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={current === t.key ? "page" : undefined}
          className={cn("-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground", current === t.key && "border-primary font-medium text-primary")}
        >
          {t.label}
          {t.count ? <span className="ml-1.5 rounded-full bg-warning/20 px-1.5 text-xs font-semibold text-foreground">{t.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

const WEEKDAY_LETTER = ["D", "L", "M", "M", "J", "V", "S"];
const MONTHS = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
export function monthBounds(ym: string) {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, "0")}`, days: last };
}
export function shiftMonth(ym: string, delta: number) {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export const validMonth = (v: string | undefined, today: string) => (v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : today.slice(0, 7));

export type CalendarRow = { personId: string; name: string; startDate: string; endDate: string; status: Status; typeName: string; typeCode?: string };
export type CalendarPerson = { id: string; name: string; note?: string };

/** Cell colour per timesheet code: annual leave, medical, unpaid, the rest (events, studies). */
const CODE_TONE: Record<string, string> = {
  CO: "bg-primary text-primary-foreground",
  CM: "bg-info text-white dark:text-background",
  CFP: "bg-muted-foreground/70 text-background",
  CS: "bg-muted-foreground/70 text-background",
};
const toneOf = (code: string | undefined) => CODE_TONE[code ?? ""] ?? "bg-success text-white dark:text-background";
const LEGEND: [string, string][] = [
  ["CO", "odihnă"],
  ["CM", "medical"],
  ["CFP", "fără plată"],
  ["EF", "evenimente și altele"],
];

/**
 * Month grid: one line per person, a coloured cell with the code for each day
 * away (pending requests are hatched); legal holidays are marked; the last line
 * counts the people away each day.
 */
export function AbsenceCalendar({
  people,
  rows,
  month,
  today,
  baseHref,
  holidays = [],
  toolbar,
}: {
  people: CalendarPerson[];
  rows: CalendarRow[];
  month: string;
  today: string;
  baseHref: string;
  holidays?: { date: string; name: string }[];
  toolbar?: React.ReactNode;
}) {
  const { from, days } = monthBounds(month);
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const sep = baseHref.includes("?") ? "&" : "?";
  const holiday = new Map(holidays.map((h) => [h.date, h.name]));
  const off = (d: string) => weekday(d) === 0 || weekday(d) === 6 || holiday.has(d);
  const ids = new Set(people.map((p) => p.id));
  const shown = rows.filter((r) => ids.has(r.personId));
  const awayOn = (d: string) => new Set(shown.filter((r) => r.startDate <= d && r.endDate >= d).map((r) => r.personId)).size;
  const counts = dates.map(awayOn);
  const peak = Math.max(0, ...counts);
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`${baseHref}${sep}month=${shiftMonth(month, -1)}`} className="rounded-md border px-2 py-1 text-sm hover:bg-muted" aria-label="Luna anterioară">
          ‹
        </Link>
        <h2 className="min-w-40 text-center font-medium capitalize">{monthLabel(month)}</h2>
        <Link href={`${baseHref}${sep}month=${shiftMonth(month, 1)}`} className="rounded-md border px-2 py-1 text-sm hover:bg-muted" aria-label="Luna următoare">
          ›
        </Link>
        {toolbar}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {LEGEND.map(([code, label]) => (
          <span key={code} className="inline-flex items-center gap-1.5">
            <span className={cn("inline-flex h-4 min-w-6 items-center justify-center rounded-sm px-0.5 text-[9px] font-semibold", toneOf(code))}>{code}</span> {label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-4 rounded-sm bg-warning/50 bg-[repeating-linear-gradient(135deg,transparent_0_3px,rgb(0_0_0/0.12)_3px_5px)]" /> în așteptare
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-4 rounded-sm bg-muted" /> weekend sau sărbătoare
        </span>
      </div>
      {people.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Nu există persoane de afișat.</p>
      ) : (
        <div className="relative w-full overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-44 border-b bg-card p-2 text-left font-medium">Persoana</th>
                {dates.map((d) => (
                  <th
                    key={d}
                    title={holiday.get(d)}
                    className={cn("w-7 min-w-7 border-b p-1 text-center font-normal", off(d) && "bg-muted text-muted-foreground", holiday.has(d) && "text-destructive", d === today && "font-semibold text-primary")}
                  >
                    <span className="block text-[9px] uppercase leading-none opacity-70">{WEEKDAY_LETTER[weekday(d)]}</span>
                    {Number(d.slice(8))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const mine = shown.filter((r) => r.personId === p.id);
                return (
                  <tr key={p.id} className="border-t">
                    <td className="sticky left-0 z-10 bg-card p-2">
                      <span className="font-medium">{p.name}</span>
                      {p.note ? <span className="block text-[11px] text-muted-foreground">{p.note}</span> : null}
                    </td>
                    {dates.map((d) => {
                      const hit = mine.find((r) => r.startDate <= d && r.endDate >= d);
                      const pending = hit && hit.status !== "approved";
                      return (
                        <td
                          key={d}
                          title={hit ? `${hit.typeName}: ${period(hit.startDate, hit.endDate)} (${LEAVE_STATUS_LABELS[hit.status]})` : holiday.get(d)}
                          className={cn(
                            "h-8 border-l p-0 text-center text-[9px] font-semibold",
                            off(d) && "bg-muted",
                            hit && !pending && toneOf(hit.typeCode),
                            pending && "bg-warning/50 bg-[repeating-linear-gradient(135deg,transparent_0_3px,rgb(0_0_0/0.12)_3px_5px)] text-foreground",
                          )}
                        >
                          {hit ? (
                            <>
                              <span aria-hidden="true">{off(d) ? "" : (hit.typeCode ?? "")}</span>
                              {d === hit.startDate || d === from ? <span className="sr-only">{`${hit.typeName} ${period(hit.startDate, hit.endDate)}`}</span> : null}
                            </>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2">
                <th scope="row" className="sticky left-0 z-10 bg-card p-2 text-left font-medium">
                  Absenți
                </th>
                {counts.map((n, i) => (
                  <td key={dates[i]} className={cn("border-l p-1 text-center tabular-nums", off(dates[i]) && "bg-muted", n === 0 ? "text-muted-foreground/50" : "font-semibold", n > 0 && n === peak && "text-warning-text")}>
                    {n}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
