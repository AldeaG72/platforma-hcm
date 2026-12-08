import {
  BarChart3, Bell, CalendarX2, CircleMinus, ClipboardList, Clock, FileSignature, Hourglass, Inbox, PartyPopper, Repeat, Stethoscope, UserCheck, Users, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { DownloadButton } from "@/components/download-button";
import { Card } from "@/components/ui/card";
import type { ChartType, DashboardPeriod, WIDGETS, WidgetKey } from "@/lib/dashboard";
import { cn } from "@/lib/utils";
import type { WidgetData } from "@/server/dashboard";
import { BarChart, DataTable, HBarChart, LineChart, PieChart } from "./charts";

type Def = (typeof WIDGETS)[number];

const ICONS: Partial<Record<WidgetKey, LucideIcon>> = {
  headcount: Users,
  turnover: Repeat,
  pending: Inbox,
  alerts: Bell,
  absent_today: CalendarX2,
  awaiting_signature: FileSignature,
  timesheet_status: Clock,
  negative_balances: CircleMinus,
  missing_data: ClipboardList,
  celebrations: PartyPopper,
  absenteeism: Stethoscope,
  averages: Hourglass,
  probation: UserCheck,
};

function Export({ def, period }: { def: Def; period: DashboardPeriod }) {
  return (
    <DownloadButton href={`/app/dashboard/export/${def.key}?period=${period}`} title={`Exportă „${def.title}” în Excel`} subtle className="h-7 gap-1.5 px-2 text-[11px]">
      Excel
    </DownloadButton>
  );
}

function List({ data }: { data: WidgetData }) {
  if (!data.list) return null;
  if (!data.list.length) return data.empty ? <p className="text-sm text-muted-foreground">{data.empty}</p> : null;
  return (
    <ul className="grid gap-2.5 text-sm">
      {data.list.map((l, i) => {
        const count = l.secondary && /^\d+$/.test(l.secondary);
        return (
          <li key={i} className="flex items-baseline justify-between gap-3">
            <span className={cn("min-w-0", l.tone === "danger" && "text-destructive", l.tone === "warning" && "font-medium")}>
              {l.tone ? <span aria-hidden="true" className={cn("mr-2 inline-block size-1.5 -translate-y-0.5 rounded-full", l.tone === "danger" ? "bg-destructive" : "bg-warning")} /> : null}
              {l.href ? (
                <Link href={l.href} className="underline-offset-4 hover:underline">
                  {l.primary}
                </Link>
              ) : (
                l.primary
              )}
              {l.secondary && !count ? <span className="mt-0.5 block text-xs text-muted-foreground">{l.secondary}</span> : null}
            </span>
            {count ? <span className="shrink-0 font-semibold tabular-nums">{l.secondary}</span> : null}
          </li>
        );
      })}
      {data.more ? (
        <li className="pt-1">
          <Link href={data.more.href} className="text-xs font-medium text-primary underline-offset-4 hover:underline">
            {data.more.text} →
          </Link>
        </li>
      ) : null}
    </ul>
  );
}

/**
 * One element of the HR dashboard (SPEC §6.16), with its Excel export. The page shows it in up to two places:
 * - "stat": the number, in the row of indicators on top;
 * - "detail": its list (requests by kind, alerts, who is absent…), in the cards below;
 * - "chart": a chart with its table.
 */
export function WidgetCard({ def, chart, data, period, mode, testId = true }: { def: Def; chart?: ChartType; data: WidgetData; period: DashboardPeriod; mode: "stat" | "detail" | "chart"; testId?: boolean }) {
  const Icon = ICONS[def.key] ?? BarChart3;
  const tid = testId ? `widget-${def.key}` : undefined;

  if (mode === "stat") {
    const kpi = data.kpi!;
    return (
      <Card className="relative flex min-w-0 flex-col gap-3 p-4 transition-[box-shadow,border-color] duration-200 hover:border-foreground/15 hover:shadow-sm" data-testid={tid}>
        <div className="flex items-center gap-2.5">
          <span className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-primary/8 text-primary ring-1 ring-primary/10 sm:flex">
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <h2 className="min-w-0 text-sm font-medium leading-tight text-muted-foreground">{def.title}</h2>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="text-2xl font-semibold sm:text-3xl tracking-tight tabular-nums">
              {kpi.href ? (
                <Link href={kpi.href} className="rounded-sm underline-offset-4 after:absolute after:inset-0 hover:underline">
                  {kpi.value}
                </Link>
              ) : (
                kpi.value
              )}
            </div>
            {kpi.hint ? <p className="mt-1 text-xs text-muted-foreground">{kpi.hint}</p> : null}
          </div>
          {data.list ? null : (
            <div className="relative z-10 shrink-0">
              <Export def={def} period={period} />
            </div>
          )}
        </div>
      </Card>
    );
  }

  const names = data.seriesNames ?? ["Valoare"];
  const unit = data.unit ?? "";
  const hasSeries = !!data.series?.length && data.series.some((p) => p.value || p.value2);
  return (
    <Card className="flex min-w-0 flex-col" data-testid={tid}>
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h2 className="truncate text-sm font-semibold">{def.title}</h2>
        </div>
        <Export def={def} period={period} />
      </div>
      <div className="flex-1 p-5">
        {mode === "chart" ? (
          hasSeries ? (
            <>
              {chart === "pie" ? (
                <PieChart data={data.series!} title={def.title} unit={unit} />
              ) : chart === "line" ? (
                <LineChart data={data.series!} names={names} title={def.title} />
              ) : def.wide ? (
                <BarChart data={data.series!} names={names} title={def.title} />
              ) : (
                <HBarChart data={data.series!} title={def.title} unit={unit} names={names} />
              )}
              {data.note ? <p className="mt-3 text-xs text-muted-foreground">{data.note}</p> : null}
              {def.wide || chart === "line" || names[1] ? <DataTable data={data.series!} names={names} header={def.title} /> : null}
            </>
          ) : (
            <EmptyChart text={data.empty ?? "Nu există date pentru perioada aleasă."} />
          )
        ) : (
          <>
            <List data={data} />
            {data.note ? <p className="mt-3 text-xs text-muted-foreground">{data.note}</p> : null}
          </>
        )}
      </div>
    </Card>
  );
}

function EmptyChart({ text }: { text: string }) {
  return (
    <div className="flex h-40 flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-center">
      <BarChart3 className="size-5 text-muted-foreground/60" aria-hidden="true" />
      <p className="max-w-64 text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
