// Small dependency-free SVG charts for the HR dashboard. Fixed categorical hue
// order (validated reference palette, light surface), thin marks, recessive grid,
// a native tooltip on every mark and a table view for screen readers / exact values.
import type { SeriesPoint } from "@/lib/dashboard";

// Theme-aware: the colours come from the design tokens, so charts follow light and dark mode.
export const SERIES = ["var(--chart-1)", "var(--chart-3)", "var(--chart-2)", "var(--chart-4)", "var(--chart-5)", "oklch(0.62 0.08 300)", "oklch(0.6 0.05 60)", "oklch(0.7 0.06 220)"];
const GRID = "var(--border)";
const AXIS_TEXT = "var(--muted-foreground)";

const fmt = (n: number) => n.toLocaleString("ro-RO");

/** Rounded top (4px) anchored to the baseline. */
function barPath(x: number, y: number, w: number, h: number) {
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

function niceMax(v: number) {
  if (v <= 2) return 2;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

function Legend({ names }: { names: (string | undefined)[] }) {
  const shown = names.filter(Boolean) as string[];
  if (shown.length < 2) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
      {shown.map((n, i) => (
        <span key={n} className="inline-flex items-center gap-1">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: SERIES[i] }} />
          {n}
        </span>
      ))}
    </div>
  );
}

const W = 520;
const H = 200;
const PAD = { l: 34, r: 8, t: 10, b: 26 };

function Axes({ max, labels, step }: { max: number; labels: string[]; step: number }) {
  const ticks = Number.isInteger(max / 2) ? [0, max / 2, max] : [0, max];
  const ih = H - PAD.t - PAD.b;
  const every = Math.ceil(labels.length / 12);
  return (
    <g fontSize="10" fill={AXIS_TEXT}>
      {ticks.map((t) => {
        const y = PAD.t + ih - (t / max) * ih;
        return (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} stroke={GRID} strokeWidth="1" />
            <text x={PAD.l - 4} y={y + 3} textAnchor="end">
              {fmt(Math.round(t * 10) / 10)}
            </text>
          </g>
        );
      })}
      {labels.map((l, i) =>
        i % every === 0 ? (
          <text key={i} x={PAD.l + step * i + step / 2} y={H - 8} textAnchor="middle">
            {l}
          </text>
        ) : null,
      )}
    </g>
  );
}

export function BarChart({ data, names, title }: { data: SeriesPoint[]; names: [string, string?]; title: string }) {
  const two = names[1] !== undefined;
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.value, d.value2 ?? 0))));
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const step = iw / Math.max(data.length, 1);
  const groupW = Math.min(step * 0.7, 56);
  const bw = two ? (groupW - 2) / 2 : groupW;
  return (
    <div>
      <Legend names={names} />
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <Axes max={max} labels={data.map((d) => d.label)} step={step} />
        {data.map((d, i) => {
          const x0 = PAD.l + step * i + (step - groupW) / 2;
          const vals = two ? [d.value, d.value2 ?? 0] : [d.value];
          return (
            <g key={i}>
              {vals.map((v, j) => {
                const h = (v / max) * ih;
                return (
                  <path key={j} d={barPath(x0 + j * (bw + 2), PAD.t + ih - h, bw, h)} fill={SERIES[j]}>
                    <title>{`${d.label} · ${names[j]}: ${fmt(v)}`}</title>
                  </path>
                );
              })}
              {/* bigger hit target than the mark */}
              <rect x={PAD.l + step * i} y={PAD.t} width={step} height={ih} fill="transparent">
                <title>{`${d.label}: ${vals.map((v, j) => `${names[j]} ${fmt(v)}`).join(", ")}`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function LineChart({ data, names, title }: { data: SeriesPoint[]; names: [string, string?]; title: string }) {
  const two = names[1] !== undefined;
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.value, d.value2 ?? 0))));
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const step = iw / Math.max(data.length, 1);
  const pt = (i: number, v: number) => [PAD.l + step * i + step / 2, PAD.t + ih - (v / max) * ih] as const;
  const lines = two ? [data.map((d) => d.value), data.map((d) => d.value2 ?? 0)] : [data.map((d) => d.value)];
  return (
    <div>
      <Legend names={names} />
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        <Axes max={max} labels={data.map((d) => d.label)} step={step} />
        {lines.map((vals, j) => (
          <g key={j}>
            <polyline points={vals.map((v, i) => pt(i, v).join(",")).join(" ")} fill="none" stroke={SERIES[j]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {vals.map((v, i) => {
              const [x, y] = pt(i, v);
              return <circle key={i} cx={x} cy={y} r="4" fill={SERIES[j]} stroke="var(--card)" strokeWidth="2" />;
            })}
          </g>
        ))}
        {data.map((d, i) => (
          <rect key={i} x={PAD.l + step * i} y={PAD.t} width={step} height={ih} fill="transparent">
            <title>{`${d.label}: ${lines.map((vals, j) => `${names[j]} ${fmt(vals[i])}`).join(", ")}`}</title>
          </rect>
        ))}
      </svg>
    </div>
  );
}

export function PieChart({ data, title, unit }: { data: SeriesPoint[]; title: string; unit: string }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const R = 70;
  const r = 44;
  const fracs = data.map((d) => (total ? d.value / total : 0));
  const arcs = data.map((d, i) => {
    const frac = fracs[i];
    const a0 = -Math.PI / 2 + fracs.slice(0, i).reduce((s, f) => s + f, 0) * Math.PI * 2;
    const a1 = a0 + frac * Math.PI * 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (ang: number, rad: number) => `${80 + rad * Math.cos(ang)},${80 + rad * Math.sin(ang)}`;
    const path = frac >= 0.9999 ? `M80,${80 - R} A${R},${R} 0 1 1 79.99,${80 - R} L79.99,${80 - r} A${r},${r} 0 1 0 80,${80 - r} Z` : `M${p(a0, R)} A${R},${R} 0 ${large} 1 ${p(a1, R)} L${p(a1, r)} A${r},${r} 0 ${large} 0 ${p(a0, r)} Z`;
    return { d, i, frac, path };
  });
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 160 160" className="size-36 shrink-0" role="img" aria-label={title}>
        {arcs.map(({ d, i, frac, path }) =>
          frac > 0 ? (
            <path key={i} d={path} fill={SERIES[i % SERIES.length]} stroke="var(--card)" strokeWidth="2">
              <title>{`${d.label}: ${fmt(d.value)} ${unit} (${Math.round(frac * 100)}%)`}</title>
            </path>
          ) : null,
        )}
        <text x="80" y="84" textAnchor="middle" fontSize="16" fontWeight="600" fill="currentColor">
          {fmt(total)}
        </text>
      </svg>
      <ul className="grid gap-1 text-xs">
        {arcs.map(({ d, i, frac }) => (
          <li key={i} className="flex items-center gap-2">
            <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: SERIES[i % SERIES.length] }} />
            <span>{d.label}</span>
            <span className="text-muted-foreground">
              {fmt(d.value)} ({Math.round(frac * 100)}%)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The exact values, collapsed under the chart. */
export function DataTable({ data, names, header }: { data: SeriesPoint[]; names: [string, string?]; header: string }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-muted-foreground">Vezi tabelul</summary>
      <table className="mt-1 w-full">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="py-1 font-normal">{header}</th>
            <th className="py-1 text-right font-normal">{names[0]}</th>
            {names[1] ? <th className="py-1 text-right font-normal">{names[1]}</th> : null}
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => (
            <tr key={i} className="border-t">
              <td className="py-1">{d.label}</td>
              <td className="py-1 text-right tabular-nums">{fmt(d.value)}</td>
              {names[1] ? <td className="py-1 text-right tabular-nums">{fmt(d.value2 ?? 0)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Horizontal bars for categories: readable in a narrow card, labels never rotated. A second series shows as a second bar. */
export function HBarChart({ data, title, unit, names }: { data: SeriesPoint[]; title: string; unit: string; names?: [string, string?] }) {
  const two = !!names?.[1];
  const max = Math.max(...data.map((d) => Math.max(d.value, two ? (d.value2 ?? 0) : 0)), 1);
  const u = unit ? ` ${unit}` : "";
  const bar = (v: number, color: string) => (
    <div className="h-2 rounded-sm bg-muted">
      <div className="h-2 rounded-r" style={{ width: `${(v / max) * 100}%`, background: color, minWidth: v > 0 ? 2 : 0 }} />
    </div>
  );
  return (
    <div className="grid gap-2">
      {two ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {names!.map((n, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-sm" style={{ background: SERIES[i] }} />
              {n}
            </span>
          ))}
        </div>
      ) : null}
      <ul className="grid gap-2 text-xs" aria-label={title}>
        {data.map((d, i) => (
          <li key={i} title={two ? `${d.label}: ${names![0]} ${fmt(d.value)}${u}; ${names![1]} ${fmt(d.value2 ?? 0)}${u}` : `${d.label}: ${fmt(d.value)}${u}`}>
            <div className="mb-0.5 flex justify-between gap-2">
              <span className="truncate">{d.label}</span>
              <span className="whitespace-nowrap tabular-nums text-muted-foreground">
                {fmt(d.value)}
                {two ? ` · ${fmt(d.value2 ?? 0)}` : null}
              </span>
            </div>
            {bar(d.value, SERIES[0])}
            {two ? <div className="mt-0.5">{bar(d.value2 ?? 0, SERIES[1])}</div> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
