import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { weekday, weekdayRo, type IsoDate } from "@/lib/dates";
import { cellText, monthNameRo, shiftMonthKey, TIMESHEET_CODES, type EffectiveDay, type MonthTotals } from "@/lib/timesheet";
import { cn } from "@/lib/utils";

export type GridRow = {
  contractId: string;
  name: string;
  employeeNo: string;
  departmentName: string | null;
  days: EffectiveDay[];
  totals: MonthTotals;
  warnings: string[];
};

export function TimesheetStatusBadge({ status }: { status: "open" | "validated" }) {
  return status === "validated" ? <Badge variant="success">Validat de HR</Badge> : <Badge variant="warning">Deschis</Badge>;
}

/** ‹ month › navigation keeping the other query parameters. */
export function MonthNav({ month, baseHref, extra = "" }: { month: string; baseHref: string; extra?: string }) {
  const sep = baseHref.includes("?") ? "&" : "?";
  return (
    <div className="flex items-center gap-2">
      <Link href={`${baseHref}${sep}month=${shiftMonthKey(month, -1)}${extra}`} className="rounded-md border px-2 py-1 text-sm hover:bg-muted" aria-label="Luna anterioară">
        ‹
      </Link>
      <h2 className="min-w-36 text-center font-medium capitalize">{monthNameRo(month)}</h2>
      <Link href={`${baseHref}${sep}month=${shiftMonthKey(month, 1)}${extra}`} className="rounded-md border px-2 py-1 text-sm hover:bg-muted" aria-label="Luna următoare">
        ›
      </Link>
    </div>
  );
}

const codeClass = (code: string) =>
  code === "SL" ? "text-muted-foreground" : code === "NE" ? "bg-destructive/15 font-semibold text-destructive" : code === "CM" ? "bg-sky-100 text-sky-900" : "bg-primary/10 font-medium text-primary";

/** Classic grid: one line per contract, the code or the hours of each day, then the totals. */
export function TimesheetGrid({ rows, days, month, isHoliday, editHref }: { rows: GridRow[]; days: IsoDate[]; month: string; isHoliday: Set<string>; editHref: (contractId: string) => string }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">Nu există angajați în pontajul acestei luni.</p>;
  const codes = [...new Set(rows.flatMap((r) => Object.keys(r.totals.codes)))].sort();
  return (
    <div className="relative w-full overflow-x-auto rounded-md border">
      <table className="w-full border-collapse text-xs" aria-label={`Pontaj ${monthNameRo(month)}`}>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 min-w-44 bg-background p-2 text-left font-medium">
              Angajat
            </th>
            {days.map((d) => {
              const wd = weekday(d);
              return (
                <th key={d} scope="col" className={cn("w-8 min-w-8 p-1 text-center font-normal", (wd === 0 || wd === 6 || isHoliday.has(d)) && "bg-muted text-muted-foreground")}>
                  <div>{Number(d.slice(8))}</div>
                  <div className="text-[10px]">{weekdayRo(d).slice(0, 2)}</div>
                </th>
              );
            })}
            <th scope="col" className="min-w-14 border-l p-1 text-center font-medium">
              Ore
            </th>
            <th scope="col" className="min-w-12 p-1 text-center font-medium">
              Zile
            </th>
            {codes.map((c) => (
              <th key={c} scope="col" className="min-w-10 p-1 text-center font-medium" title={TIMESHEET_CODES[c] ?? c}>
                {c}
              </th>
            ))}
            <th scope="col" className="min-w-12 p-1 text-center font-medium" title="Ore suplimentare (plătite + compensate)">
              Supl.
            </th>
            <th scope="col" className="min-w-12 p-1 text-center font-medium" title="Ore de noapte">
              Noapte
            </th>
            <th scope="col" className="min-w-12 p-1 text-center font-medium" title="Ore lucrate în weekend și sărbători legale">
              W/SL
            </th>
            <th scope="col" className="min-w-12 p-1 text-center font-medium" title="Tichete de masă">
              Tichete
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.contractId} className="border-t">
              <th scope="row" className="sticky left-0 z-10 bg-background p-2 text-left font-normal">
                <Link href={editHref(r.contractId)} className="font-medium hover:underline">
                  {r.name}
                </Link>
                <div className="text-[11px] text-muted-foreground">
                  marca {r.employeeNo}
                  {r.departmentName ? ` · ${r.departmentName}` : ""}
                </div>
                {r.warnings.map((w) => (
                  <div key={w} className="text-[11px] text-destructive">
                    {w}
                  </div>
                ))}
              </th>
              {r.days.map((d) => {
                const wd = weekday(d.date);
                const text = cellText(d);
                return (
                  <td
                    key={d.date}
                    title={d.code ? (TIMESHEET_CODES[d.code] ?? d.code) : d.edited ? "Modificat manual" : undefined}
                    className={cn(
                      "h-8 border-l p-0 text-center tabular-nums",
                      (wd === 0 || wd === 6 || isHoliday.has(d.date)) && "bg-muted",
                      !d.employed && "bg-muted/60",
                      d.code && codeClass(d.code),
                      d.edited && "underline decoration-dotted",
                    )}
                  >
                    {text}
                  </td>
                );
              })}
              <td className="border-l p-1 text-center font-medium tabular-nums">{r.totals.workedHours}</td>
              <td className="p-1 text-center tabular-nums">{r.totals.workedDays}</td>
              {codes.map((c) => (
                <td key={c} className="p-1 text-center tabular-nums">
                  {r.totals.codes[c] || ""}
                </td>
              ))}
              <td className="p-1 text-center tabular-nums">{r.totals.overtimePaid + r.totals.overtimeTimeOff || ""}</td>
              <td className="p-1 text-center tabular-nums">{r.totals.night || ""}</td>
              <td className="p-1 text-center tabular-nums">{r.totals.weekendHoliday || ""}</td>
              <td className="p-1 text-center tabular-nums">{r.totals.mealTickets || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CodeLegend({ codes }: { codes?: string[] }) {
  const list = Object.entries(TIMESHEET_CODES).filter(([k]) => !codes || codes.includes(k));
  return (
    <p className="text-xs text-muted-foreground">
      <span className="font-medium">Legendă: </span>
      {list.map(([k, v]) => `${k} – ${v}`).join(" · ")}. Cifrele sunt orele lucrate; „+2” = ore suplimentare; subliniat punctat = modificat manual.
    </p>
  );
}
