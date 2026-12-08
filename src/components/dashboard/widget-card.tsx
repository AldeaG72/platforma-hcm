import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChartType, DashboardPeriod, WIDGETS } from "@/lib/dashboard";
import { cn } from "@/lib/utils";
import type { WidgetData } from "@/server/dashboard";
import { BarChart, DataTable, HBarChart, LineChart, PieChart } from "./charts";
import { DownloadButton } from "@/components/download-button";

type Def = (typeof WIDGETS)[number];

/** One element of the HR dashboard (SPEC §6.16): a number, a list or a chart, with its Excel export. */
export function WidgetCard({ def, chart, data, period }: { def: Def; chart?: ChartType; data: WidgetData; period: DashboardPeriod }) {
  const names = data.seriesNames ?? ["Valoare"];
  const unit = data.unit ?? "";
  const hasSeries = !!data.series?.length && data.series.some((p) => p.value || p.value2);
  return (
    <Card className={cn("flex min-w-0 flex-col", def.wide && "md:col-span-2")} data-testid={`widget-${def.key}`}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardDescription>{def.title}</CardDescription>
            {data.kpi ? (
              <CardTitle className="text-3xl tabular-nums">
                {data.kpi.href ? (
                  <Link href={data.kpi.href} className="hover:underline">
                    {data.kpi.value}
                  </Link>
                ) : (
                  data.kpi.value
                )}
              </CardTitle>
            ) : null}
            {data.kpi?.hint ? <p className="mt-1 text-xs text-muted-foreground">{data.kpi.hint}</p> : null}
          </div>
          <DownloadButton href={`/app/dashboard/export/${def.key}?period=${period}`} title="Exportă datele în Excel" className="h-7 px-2">
            Excel
          </DownloadButton>
        </div>
      </CardHeader>
      <CardContent className="flex-1">
        {data.series ? (
          hasSeries ? (
            <>
              {chart === "pie" ? (
                <PieChart data={data.series} title={def.title} unit={unit} />
              ) : chart === "line" ? (
                <LineChart data={data.series} names={names} title={def.title} />
              ) : def.wide ? (
                <BarChart data={data.series} names={names} title={def.title} />
              ) : (
                <HBarChart data={data.series} title={def.title} unit={unit} names={names} />
              )}
              {data.note ? <p className="mt-2 text-xs text-muted-foreground">{data.note}</p> : null}
              {def.wide || chart === "line" || names[1] ? <DataTable data={data.series} names={names} header={def.title} /> : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{data.empty ?? "Nu există date pentru perioada aleasă."}</p>
          )
        ) : null}
        {data.list ? (
          data.list.length ? (
            <ul className="grid gap-1.5 text-sm">
              {data.list.map((l, i) => (
                <li key={i} className="flex items-baseline justify-between gap-2">
                  <span className={cn("min-w-0", l.tone === "danger" && "text-destructive", l.tone === "warning" && "font-medium")}>
                    {l.href ? (
                      <Link href={l.href} className="hover:underline">
                        {l.primary}
                      </Link>
                    ) : (
                      l.primary
                    )}
                    {l.secondary && !/^\d+$/.test(l.secondary) ? <span className="block text-xs text-muted-foreground">{l.secondary}</span> : null}
                  </span>
                  {l.secondary && /^\d+$/.test(l.secondary) ? <span className="tabular-nums font-semibold">{l.secondary}</span> : null}
                </li>
              ))}
              {data.more ? (
                <li>
                  <Link href={data.more.href} className="text-xs text-primary hover:underline">
                    {data.more.text}
                  </Link>
                </li>
              ) : null}
            </ul>
          ) : data.empty ? (
            <p className="text-sm text-muted-foreground">{data.empty}</p>
          ) : null
        ) : null}
      </CardContent>
    </Card>
  );
}
