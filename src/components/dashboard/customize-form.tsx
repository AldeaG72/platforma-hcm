"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
import { CHART_LABELS, PERIOD_LABELS, WIDGETS, type DashboardLayout, type DashboardPeriod, type WidgetKey } from "@/lib/dashboard";
import { cn } from "@/lib/utils";

type Row = { key: WidgetKey; on: boolean; chart?: string };

/** Checkboxes, order (drag & drop or arrows), chart type and period (SPEC §6.16). */
export function CustomizeForm({ layout, action }: { layout: DashboardLayout; action: (fd: FormData) => Promise<void> }) {
  const initial: Row[] = [
    ...layout.widgets.map((w) => ({ key: w.key, on: true, chart: w.chart })),
    ...WIDGETS.filter((d) => !layout.widgets.some((w) => w.key === d.key)).map((d) => ({ key: d.key, on: false, chart: d.charts[0] })),
  ];
  const [rows, setRows] = useState(initial);
  const [dragging, setDragging] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= rows.length || from === to) return;
    const next = [...rows];
    const [r] = next.splice(from, 1);
    next.splice(to, 0, r);
    setRows(next);
  };
  const update = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <form action={action} className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="period" className="text-sm font-medium">
          Perioada implicită
        </label>
        <NativeSelect id="period" name="period" defaultValue={layout.period} className="w-auto">
          {(Object.keys(PERIOD_LABELS) as DashboardPeriod[]).map((p) => (
            <option key={p} value={p}>
              {PERIOD_LABELS[p]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <ol className="grid gap-2" aria-label="Elementele panoului, în ordinea afișării">
        {rows.map((r, i) => {
          const def = WIDGETS.find((w) => w.key === r.key)!;
          return (
            <li
              key={r.key}
              draggable
              onDragStart={() => setDragging(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragging !== null) move(dragging, i);
                setDragging(null);
              }}
              onDragEnd={() => setDragging(null)}
              className={cn("flex flex-wrap items-center gap-3 rounded-md border bg-card px-3 py-2", !r.on && "opacity-60", dragging === i && "ring-2 ring-primary")}
              data-testid={`row-${r.key}`}
            >
              <span className="cursor-grab select-none text-muted-foreground" aria-hidden title="Trageți pentru a muta">
                ⋮⋮
              </span>
              <input type="hidden" name={`pos_${r.key}`} value={i} />
              <label className="flex min-w-0 flex-1 items-start gap-2">
                <input type="checkbox" name={`on_${r.key}`} checked={r.on} onChange={(e) => update(i, { on: e.target.checked })} className="mt-1" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{def.title}</span>
                  <span className="block text-xs text-muted-foreground">{def.description}</span>
                </span>
              </label>
              {def.charts.length > 1 ? (
                <NativeSelect name={`chart_${r.key}`} value={r.chart} onChange={(e) => update(i, { chart: e.target.value })} className="w-auto" aria-label={`Tip de grafic pentru ${def.title}`}>
                  {def.charts.map((c) => (
                    <option key={c} value={c}>
                      {CHART_LABELS[c]}
                    </option>
                  ))}
                </NativeSelect>
              ) : null}
              <span className="flex gap-1">
                <Button type="button" variant="ghost" size="sm" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Mută mai sus: ${def.title}`}>
                  ↑
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => move(i, i + 1)} disabled={i === rows.length - 1} aria-label={`Mută mai jos: ${def.title}`}>
                  ↓
                </Button>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="scope" value="me">
          Salvează panoul meu
        </Button>
        <Button type="submit" name="scope" value="company" variant="outline">
          Salvează ca panou implicit al firmei
        </Button>
      </div>
    </form>
  );
}
