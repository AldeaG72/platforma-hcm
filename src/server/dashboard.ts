import "server-only";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { withContext } from "@/db/context";
import { contract, costCenter, dashboardLayout, department, leaveRequest, leaveType, payrollMonth, payrollStatement, payrollStatementLine, person, termination, workPoint } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { celebrationText } from "@/lib/celebrations";
import { companyCelebrations } from "./celebrations";
import { DEFAULT_LAYOUT, foldOther, PROFILE_GAPS, profileGaps, monthEnd, normalizeLayout, PERIOD_LABELS, periodRange, shortMonth, widgetDef, type DashboardLayout, type DashboardPeriod, type SeriesPoint, type WidgetKey } from "@/lib/dashboard";
import { formatRo, type IsoDate } from "@/lib/dates";
import { fullName, WORK_MODE_LABELS } from "@/lib/personnel-labels";
import { absenteeismRate, activeOn, AGE_GROUPS, averageYears, overlapDays, ageGroup, SENIORITY_BANDS, seniorityBand, turnoverRate } from "@/lib/reports";
import { monthNameRo, shiftMonthKey } from "@/lib/timesheet";
import { companyAlerts } from "./alerts";
import { requestCounts } from "./document-requests";
import { listGenerated } from "./hr-documents";
import { AccessError, leaveCounts, type LeaveActor } from "./leave";
import { todayIso } from "./personnel";
import type { ReportSheet } from "./reports";
import { timesheetStatus } from "./timesheet";

// ---------------------------------------------------------------- layout

const COMPANY_DEFAULT = "*";

/** The user's layout, else the company default, else the platform default. */
export async function getLayout(actor: LeaveActor): Promise<DashboardLayout & { source: "user" | "company" | "platform" }> {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const rows = await tx.select().from(dashboardLayout);
    const mine = rows.find((r) => r.userId === actor.audit.userId);
    if (mine) return { ...normalizeLayout(mine), source: "user" as const };
    const def = rows.find((r) => r.userId === COMPANY_DEFAULT);
    if (def) return { ...normalizeLayout(def), source: "company" as const };
    return { ...DEFAULT_LAYOUT, source: "platform" as const };
  });
}

/** The company default only, for the customize screen. */
export async function getCompanyDefault(actor: LeaveActor): Promise<DashboardLayout | null> {
  if (!actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [row] = await tx.select().from(dashboardLayout).where(eq(dashboardLayout.userId, COMPANY_DEFAULT));
    return row ? normalizeLayout(row) : null;
  });
}

/** Saves the user's own layout, or (asDefault) the company default for users who have none. */
export async function saveLayout(actor: LeaveActor, raw: unknown, asDefault = false) {
  if (!actor.isHr || !actor.audit.userId) throw new AccessError();
  const layout = normalizeLayout(raw);
  const userId = asDefault ? COMPANY_DEFAULT : actor.audit.userId;
  await withContext({ companyId: actor.companyId }, async (tx) => {
    await tx
      .insert(dashboardLayout)
      .values({ companyId: actor.companyId, userId, widgets: layout.widgets, period: layout.period })
      .onConflictDoUpdate({ target: [dashboardLayout.companyId, dashboardLayout.userId], set: { widgets: layout.widgets, period: layout.period, updatedAt: new Date() } });
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: asDefault ? "dashboard.default_saved" : "dashboard.saved", entityType: "dashboard_layout", summary: `${layout.widgets.length} elemente, ${PERIOD_LABELS[layout.period]}` });
  });
  return layout;
}

/** Back to the company default (or the platform default). */
export async function resetLayout(actor: LeaveActor) {
  if (!actor.isHr || !actor.audit.userId) throw new AccessError();
  await withContext({ companyId: actor.companyId }, (tx) => tx.delete(dashboardLayout).where(eq(dashboardLayout.userId, actor.audit.userId!)));
}

// ---------------------------------------------------------------- widget data

export type WidgetData = {
  kpi?: { value: string; hint?: string; href?: string };
  series?: SeriesPoint[];
  seriesNames?: [string, string?];
  list?: { primary: string; secondary?: string; href?: string; tone?: "danger" | "warning" }[];
  more?: { text: string; href: string };
  empty?: string;
  /** A note under the chart (e.g. which payroll months the real cost uses). */
  note?: string;
  /** Unit for the chart values ("lei"). */
  unit?: string;
  /** The data behind the element, for the Excel export. */
  sheet: ReportSheet;
};

const seriesSheet = (name: string, header: string, s: SeriesPoint[], names: [string, string?] = ["Valoare"]): ReportSheet => ({
  name,
  columns: [{ key: "label", header, width: 24 }, { key: "value", header: names[0], width: 14, kind: "number" }, ...(names[1] ? [{ key: "value2", header: names[1], width: 14, kind: "number" as const }] : [])],
  rows: s.map((p) => ({ label: p.label, value: p.value, value2: p.value2 ?? null })),
});

const listSheet = (name: string, rows: { primary: string; secondary?: string }[], h: [string, string] = ["Persoana", "Detalii"]): ReportSheet => ({
  name,
  columns: [{ key: "primary", header: h[0], width: 28 }, { key: "secondary", header: h[1], width: 50 }],
  rows: rows.map((r) => ({ primary: r.primary, secondary: r.secondary ?? null })),
});

/**
 * One loader per dashboard render: each source is read once even when several
 * elements use it.
 */
function loaders(actor: LeaveActor, today: IsoDate) {
  const memo = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, f: () => Promise<T>) => {
    if (!memo.has(key)) memo.set(key, f());
    return memo.get(key) as Promise<T>;
  };
  return {
    contracts: () =>
      once("contracts", () =>
        withContext({ companyId: actor.companyId }, async (tx) => {
          const rows = await tx.select({ c: contract, p: person }).from(contract).innerJoin(person, eq(person.id, contract.personId));
          const ends = await tx.select({ contractId: termination.contractId, date: termination.terminationDate }).from(termination);
          const endOf = new Map(ends.map((e) => [e.contractId, e.date]));
          const [depts, points, centers] = await Promise.all([tx.select().from(department), tx.select().from(workPoint), tx.select().from(costCenter)]);
          return {
            rows: rows.map((r) => ({ ...r, end: endOf.get(r.c.id) ?? null })),
            dept: new Map(depts.map((d) => [d.id, d.name])),
            point: new Map(points.map((d) => [d.id, d.name])),
            center: new Map(centers.map((d) => [d.id, d.name])),
          };
        }),
      ),
    alerts: () => once("alerts", () => companyAlerts(actor.companyId, today)),
    /** Employer total cost per contract from the approved payroll statements of these months. */
    payrollCost: (months: string[]) =>
      once(`payroll:${months.join(",")}`, () =>
        withContext({ companyId: actor.companyId }, (tx) =>
          tx
            .select({ month: payrollMonth.month, contractId: payrollStatementLine.contractId, totalCost: payrollStatementLine.totalCost })
            .from(payrollStatementLine)
            .innerJoin(payrollStatement, eq(payrollStatement.id, payrollStatementLine.statementId))
            .innerJoin(payrollMonth, eq(payrollMonth.id, payrollStatement.payrollMonthId))
            .where(and(eq(payrollStatement.isCurrent, true), eq(payrollMonth.status, "approved"), inArray(payrollMonth.month, months.length ? months : ["-"]))),
        ),
      ),
    leaveRows: (from: IsoDate, to: IsoDate) =>
      once(`leave:${from}:${to}`, () =>
        withContext({ companyId: actor.companyId }, (tx) =>
          tx
            .select({ start: leaveRequest.startDate, end: leaveRequest.endDate, days: leaveRequest.days, code: leaveType.code, kind: leaveType.kind, typeName: leaveType.name, lastName: person.lastName, firstName: person.firstName, personId: person.id })
            .from(leaveRequest)
            .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
            .innerJoin(contract, eq(contract.id, leaveRequest.contractId))
            .innerJoin(person, eq(person.id, contract.personId))
            .where(and(eq(leaveRequest.status, "approved"), lte(leaveRequest.startDate, to), gte(leaveRequest.endDate, from))),
        ),
      ),
  };
}

type Loaders = ReturnType<typeof loaders>;

async function distribution(L: Loaders, today: IsoDate, name: string, header: string, labelOf: (r: Awaited<ReturnType<Loaders["contracts"]>>["rows"][number], k: Awaited<ReturnType<Loaders["contracts"]>>) => string, order?: readonly string[]): Promise<WidgetData> {
  const k = await L.contracts();
  const active = k.rows.filter((r) => activeOn(r.c, r.end, today));
  const counts = new Map<string, number>();
  for (const r of active) counts.set(labelOf(r, k), (counts.get(labelOf(r, k)) ?? 0) + 1);
  const raw = order ? [...order.map((label) => ({ label, value: counts.get(label) ?? 0 }))] : [...counts].map(([label, value]) => ({ label, value }));
  const series = order ? raw : foldOther(raw, 8);
  return { series, seriesNames: ["Angajați"], empty: active.length ? undefined : "Nu există angajați activi.", sheet: seriesSheet(name, header, order ? raw : [...raw].sort((a, b) => b.value - a.value), ["Angajați"]) };
}

type ContractRow = Awaited<ReturnType<Loaders["contracts"]>>["rows"][number];
type Contracts = Awaited<ReturnType<Loaders["contracts"]>>;

/**
 * Cost per department or cost center, two ways (de confirmat): the base cost
 * is the sum of the base salaries of the active contracts (monthly); the real
 * cost is the employer total cost from the approved payroll statements of the
 * period, as a monthly average, grouped by the contract's current department or
 * cost center.
 */
async function costBy(L: Loaders, today: IsoDate, period: DashboardPeriod, months: string[], name: string, header: string, labelOf: (r: ContractRow, k: Contracts) => string): Promise<WidgetData> {
  const k = await L.contracts();
  const base = new Map<string, number>();
  const real = new Map<string, number>();
  for (const r of k.rows.filter((r) => activeOn(r.c, r.end, today))) base.set(labelOf(r, k), (base.get(labelOf(r, k)) ?? 0) + Number(r.c.baseSalary ?? 0));
  // "luna aceasta": the latest approved statement among the months shown
  const all = await L.payrollCost(months);
  const latest = all.reduce((m, l) => (l.month > m ? l.month : m), "");
  const lines = period === "month" ? all.filter((l) => l.month === latest) : all;
  const paidMonths = [...new Set(lines.map((l) => l.month))].sort();
  const byId = new Map(k.rows.map((r) => [r.c.id, r]));
  for (const l of lines) {
    const r = byId.get(l.contractId);
    const label = r ? labelOf(r, k) : "—";
    real.set(label, (real.get(label) ?? 0) + Number(l.totalCost ?? 0));
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  const labels = [...new Set([...base.keys(), ...real.keys()])];
  const raw = labels.map((label) => ({ label, value: round(base.get(label) ?? 0), value2: paidMonths.length ? round((real.get(label) ?? 0) / paidMonths.length) : 0 }));
  const names: [string, string] = ["Cost de bază (lei/lună)", "Cost real din state (lei/lună)"];
  const note = paidMonths.length
    ? `Costul real: media lunară din ${paidMonths.length === 1 ? "statul aprobat pe" : `cele ${paidMonths.length} state aprobate pe`} ${paidMonths.map(monthNameRo).join(", ")} (cost total angajator, inclusiv CAM).`
    : "Costul real apare după ce statele de plată din perioadă sunt aprobate.";
  return {
    series: foldOther(raw, 8),
    seriesNames: names,
    unit: "lei",
    note,
    empty: raw.length ? undefined : "Nu există angajați activi sau state aprobate.",
    sheet: seriesSheet(name, header, [...raw].sort((a, b) => b.value - a.value), names),
  };
}

async function compute(key: WidgetKey, actor: LeaveActor, L: Loaders, period: DashboardPeriod, today: IsoDate): Promise<WidgetData> {
  const range = periodRange(period, today);
  const deptOf = (r: { c: { departmentId: string | null } }, k: { dept: Map<string, string> }) => (r.c.departmentId ? (k.dept.get(r.c.departmentId) ?? "—") : "Fără departament");
  switch (key) {
    case "headcount": {
      const k = await L.contracts();
      const active = k.rows.filter((r) => activeOn(r.c, r.end, today));
      const people = new Set(active.map((r) => r.p.id)).size;
      const suspended = active.filter((r) => r.c.status === "suspended").length;
      return {
        kpi: {
          value: String(people),
          hint: `${people === 1 ? "persoană" : "persoane"} · ${active.length} ${active.length === 1 ? "contract activ" : "contracte active"}${suspended ? `, ${suspended} ${suspended === 1 ? "suspendat" : "suspendate"}` : ""}`,
          href: "/app/employees",
        },
        sheet: { name: "Angajați activi", columns: [{ key: "label", header: "Indicator", width: 30 }, { key: "value", header: "Valoare", width: 12, kind: "number" }], rows: [{ label: "Contracte active", value: active.length }, { label: "Persoane", value: people }, { label: "Contracte suspendate", value: suspended }] },
      };
    }
    case "turnover": {
      const k = await L.contracts();
      const start = k.rows.filter((r) => activeOn(r.c, r.end, range.from)).length;
      const end = k.rows.filter((r) => activeOn(r.c, r.end, range.to)).length;
      const exits = k.rows.filter((r) => r.end && r.end >= range.from && r.end <= range.to).length;
      const hires = k.rows.filter((r) => r.c.startDate >= range.from && r.c.startDate <= range.to).length;
      const rate = turnoverRate(exits, start, end);
      return {
        kpi: { value: `${rate.toLocaleString("ro-RO")}%`, hint: `${hires} intrări · ${exits} ieșiri · ${formatRo(range.from)} – ${formatRo(range.to)}`, href: "/app/reports" },
        sheet: { name: "Fluctuație", columns: [{ key: "label", header: "Indicator", width: 36 }, { key: "value", header: "Valoare", width: 12, kind: "number" }], rows: [{ label: `Activi la ${formatRo(range.from)}`, value: start }, { label: `Activi la ${formatRo(range.to)}`, value: end }, { label: "Intrări", value: hires }, { label: "Ieșiri", value: exits }, { label: "Rata fluctuației (%)", value: rate }] },
      };
    }
    case "hires_exits": {
      const k = await L.contracts();
      const series = range.months.map((m) => ({ label: shortMonth(m), value: k.rows.filter((r) => r.c.startDate.slice(0, 7) === m).length, value2: k.rows.filter((r) => r.end?.slice(0, 7) === m).length }));
      return { series, seriesNames: ["Angajări", "Plecări"], sheet: seriesSheet("Angajări și plecări", "Luna", range.months.map((m, i) => ({ ...series[i], label: monthNameRo(m) })), ["Angajări", "Plecări"]) };
    }
    case "headcount_trend": {
      const k = await L.contracts();
      const series = range.months.map((m) => {
        const at = monthEnd(m) < today ? monthEnd(m) : today;
        return { label: shortMonth(m), value: k.rows.filter((r) => activeOn(r.c, r.end, at)).length };
      });
      return { series, seriesNames: ["Contracte active"], sheet: seriesSheet("Efectiv în timp", "Luna", range.months.map((m, i) => ({ ...series[i], label: monthNameRo(m) })), ["Contracte active"]) };
    }
    case "leave_by_month": {
      const rows = await L.leaveRows(`${range.months[0]}-01`, today > range.to ? today : monthEnd(range.months[range.months.length - 1]));
      const series = range.months.map((m) => ({
        label: shortMonth(m),
        value: rows.filter((r) => r.kind === "annual" && r.start.slice(0, 7) === m).reduce((s, r) => s + r.days, 0),
        value2: rows.filter((r) => r.code === "CM" && r.start.slice(0, 7) === m).reduce((s, r) => s + r.days, 0),
      }));
      return { series, seriesNames: ["Zile CO", "Zile CM"], sheet: seriesSheet("Concedii pe lună", "Luna", range.months.map((m, i) => ({ ...series[i], label: monthNameRo(m) })), ["Zile CO", "Zile CM"]) };
    }
    case "absent_today": {
      const rows = (await L.leaveRows(today, today)).filter((r) => r.start <= today && r.end >= today);
      const list = rows.map((r) => ({ primary: fullName(r), secondary: `${r.typeName} · până la ${formatRo(r.end)}`, href: `/app/employees/${r.personId}?tab=leave` }));
      return { kpi: { value: String(list.length), hint: list.length === 1 ? "persoană absentă azi" : "persoane absente azi", href: "/app/leave?view=calendar" }, list, empty: "Toată lumea este prezentă azi.", sheet: listSheet("Absenți azi", list, ["Persoana", "Motivul"]) };
    }
    case "pending": {
      const [leave, reqs] = await Promise.all([leaveCounts(actor, today), requestCounts(actor.companyId)]);
      const list = [
        { primary: "Cereri de concediu de aprobat", secondary: String(leave.pending), href: "/app/leave?view=pending" },
        { primary: "Solicitări noi de documente", secondary: String(reqs.new), href: "/app/requests" },
        { primary: "Documente de verificat (furnizor)", secondary: String(reqs.toCheck), href: "/app/requests" },
        { primary: "Documente de semnat", secondary: String(reqs.toSign), href: "/app/requests" },
        { primary: "Corectări de date cerute", secondary: String(leave.openCorrections), href: "/app/leave?view=corrections" },
      ];
      const total = leave.pending + reqs.new + reqs.toCheck + reqs.toSign + leave.openCorrections;
      return { kpi: { value: String(total), hint: "de rezolvat" }, list, sheet: listSheet("Cereri în așteptare", list, ["Tip", "Număr"]) };
    }
    case "awaiting_signature": {
      const rows = await listGenerated(actor.companyId, { status: ["awaiting_signature"] });
      const list = rows.map((g) => ({ primary: fullName(g), secondary: `${g.title} · ${formatRo(g.createdAt.toISOString().slice(0, 10))}`, href: `/app/documents/${g.id}` }));
      return { kpi: { value: String(list.length), hint: "documente așteaptă copia semnată", href: "/app/documents" }, list: list.slice(0, 5), more: list.length > 5 ? { text: `și încă ${list.length - 5}`, href: "/app/documents" } : undefined, empty: "Toate documentele au copia semnată.", sheet: listSheet("Fără copie semnată", list, ["Persoana", "Document"]) };
    }
    case "timesheet_status": {
      const cur = today.slice(0, 7);
      const months = [shiftMonthKey(cur, -1), cur];
      const st = await Promise.all(months.map((m) => timesheetStatus(actor, m)));
      const list = months.map((m, i) => ({ primary: `Pontaj ${monthNameRo(m)}`, secondary: st[i] === "validated" ? "Validat" : st[i] === "open" ? "Deschis (nevalidat)" : "Neînceput", href: `/app/timesheet?month=${m}`, tone: st[i] === "validated" ? undefined : i === 0 ? ("warning" as const) : undefined }));
      return { list, sheet: listSheet("Starea pontajului", list, ["Luna", "Stare"]) };
    }
    case "alerts": {
      const all = await L.alerts();
      const danger = all.filter((a) => a.severity === "danger").length;
      const warning = all.filter((a) => a.severity === "warning").length;
      const list = all.map((a) => ({ primary: a.name, secondary: `${a.date ? `${formatRo(a.date)} · ` : ""}${a.text}`, href: a.href, tone: a.severity === "danger" ? ("danger" as const) : a.severity === "warning" ? ("warning" as const) : undefined }));
      return { kpi: { value: String(all.length), hint: `${danger} depășite · ${warning} urgente`, href: "/app/alerts" }, list: list.slice(0, 5), more: list.length > 5 ? { text: `Toate cele ${list.length} alerte`, href: "/app/alerts" } : undefined, empty: "Nicio alertă.", sheet: listSheet("Alerte", list, ["Persoana", "Alerta"]) };
    }
    case "negative_balances": {
      const all = (await L.alerts()).filter((a) => a.kind === "negative_leave");
      const list = all.map((a) => ({ primary: a.name, secondary: a.text, href: a.href, tone: "warning" as const }));
      return { kpi: { value: String(list.length), hint: list.length === 1 ? "angajat cu sold negativ" : "angajați cu sold negativ" }, list: list.slice(0, 5), more: list.length > 5 ? { text: `Toate cele ${list.length}`, href: "/app/alerts?kind=negative_leave" } : undefined, empty: "Niciun sold de CO negativ.", sheet: listSheet("Solduri CO negative", list) };
    }
    case "missing_data": {
      const k = await L.contracts();
      const byPerson = new Map<string, { name: string; gaps: Set<string> }>();
      for (const r of k.rows.filter((r) => activeOn(r.c, r.end, today))) {
        const gaps = profileGaps({ person: r.p, contract: r.c });
        if (!gaps.length) continue;
        const e = byPerson.get(r.p.id) ?? { name: `${r.p.lastName} ${r.p.firstName}`, gaps: new Set<string>() };
        for (const g of gaps) e.gaps.add(g);
        byPerson.set(r.p.id, e);
      }
      const order = new Map(PROFILE_GAPS.map((g, i) => [g.label, i]));
      const rows = [...byPerson]
        .map(([id, e]) => ({ id, name: e.name, gaps: [...e.gaps].sort((a, b) => order.get(a)! - order.get(b)!) }))
        .sort((a, b) => b.gaps.length - a.gaps.length || a.name.localeCompare(b.name, "ro"));
      const list = rows.map((r) => ({ primary: r.name, secondary: `Lipsește: ${r.gaps.join(", ")}`, href: `/app/employees/${r.id}`, tone: "warning" as const }));
      const total = rows.reduce((n, r) => n + r.gaps.length, 0);
      return {
        kpi: { value: String(rows.length), hint: rows.length ? `${total} ${total === 1 ? "câmp necompletat" : "câmpuri necompletate"}` : "Profiluri complete" },
        list: list.slice(0, 5),
        note: list.length > 5 ? `Încă ${list.length - 5} angajați: lista completă în exportul Excel.` : undefined,
        empty: "Toți angajații activi au profilul complet.",
        sheet: listSheet("Date lipsă", list, ["Persoana", "Ce lipsește"]),
      };
    }
    case "absenteeism": {
      const k = await L.contracts();
      const headcount = new Set(k.rows.filter((r) => activeOn(r.c, r.end, today)).map((r) => r.p.id)).size;
      const sick = (await L.leaveRows(range.from, range.to)).filter((l) => l.code === "CM");
      const days = sick.reduce((n, l) => n + overlapDays(l.start, l.end, range.from, range.to), 0);
      const periodDays = overlapDays(range.from, range.to, range.from, range.to);
      const rate = absenteeismRate(days, headcount, periodDays);
      const people = new Set(sick.map((l) => l.personId)).size;
      return {
        kpi: { value: `${rate.toLocaleString("ro-RO")}%`, hint: `${days} ${days === 1 ? "zi" : "zile"} CM · ${people} ${people === 1 ? "persoană" : "persoane"}`, href: "/app/leave?view=sick" },
        sheet: { name: "Absenteism medical", columns: [{ key: "k", header: "Indicator", width: 36 }, { key: "v", header: "Valoare", width: 14 }], rows: [{ k: "Zile de concediu medical", v: days }, { k: "Persoane", v: people }, { k: "Angajați activi azi", v: headcount }, { k: "Zile calendaristice în perioadă", v: periodDays }, { k: "Rata (%)", v: rate }] },
      };
    }
    case "averages": {
      const k = await L.contracts();
      const active = k.rows.filter((r) => activeOn(r.c, r.end, today));
      const firstStart = new Map<string, string>();
      for (const r of active) if (!firstStart.has(r.p.id) || r.c.startDate < firstStart.get(r.p.id)!) firstStart.set(r.p.id, r.c.startDate);
      const births = [...new Map(active.filter((r) => r.p.birthDate).map((r) => [r.p.id, r.p.birthDate!])).values()];
      const seniority = averageYears([...firstStart.values()], today);
      const age = averageYears(births, today);
      const yrs = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("ro-RO")} ani`);
      return {
        kpi: { value: yrs(seniority), hint: `Vârsta medie: ${yrs(age)}` },
        sheet: { name: "Medii", columns: [{ key: "k", header: "Indicator", width: 30 }, { key: "v", header: "Ani", width: 12 }], rows: [{ k: "Vechime medie în firmă", v: seniority }, { k: "Vârstă medie", v: age }] },
      };
    }
    case "probation": {
      const k = await L.contracts();
      const rows = k.rows
        .filter((r) => activeOn(r.c, r.end, today) && r.c.probationEndDate && r.c.probationEndDate >= today)
        .sort((a, b) => a.c.probationEndDate!.localeCompare(b.c.probationEndDate!));
      const list = rows.map((r) => ({ primary: `${r.p.lastName} ${r.p.firstName}`, secondary: `Proba se încheie pe ${formatRo(r.c.probationEndDate!)} · ${r.c.jobTitle}`, href: `/app/employees/${r.p.id}` }));
      return {
        kpi: { value: String(list.length), hint: list.length === 1 ? "angajat în probă" : "angajați în probă" },
        list: list.slice(0, 5),
        note: list.length > 5 ? `Încă ${list.length - 5}: lista completă în exportul Excel.` : undefined,
        empty: "Niciun angajat în perioada de probă.",
        sheet: listSheet("În probă", list, ["Persoana", "Proba"]),
      };
    }
    case "celebrations": {
      const all = await companyCelebrations(actor, today, 30);
      const list = all.map((c) => ({ primary: c.name, secondary: `${formatRo(c.date).slice(0, 5)} · ${celebrationText(c)}`, href: `/app/employees/${c.personId}` }));
      return {
        list: list.slice(0, 6),
        note: list.length > 6 ? `Încă ${list.length - 6}: lista completă în exportul Excel.` : undefined,
        empty: "Nicio aniversare în următoarele 30 de zile (sau nimeni nu și-a dat acordul să apară).",
        sheet: listSheet("Aniversări", list, ["Persoana", "Aniversarea"]),
      };
    }
    case "by_department":
      return distribution(L, today, "Pe departamente", "Departament", deptOf);
    case "by_work_point":
      return distribution(L, today, "Pe puncte de lucru", "Punct de lucru", (r, k) => (r.c.workPointId ? (k.point.get(r.c.workPointId) ?? "—") : "Fără punct de lucru"));
    case "by_work_mode":
      return distribution(L, today, "Pe mod de lucru", "Mod de lucru", (r) => WORK_MODE_LABELS[r.c.workMode as keyof typeof WORK_MODE_LABELS] ?? r.c.workMode);
    case "age":
      return distribution(L, today, "Vârstă", "Grupa de vârstă", (r) => (r.p.birthDate ? ageGroup(r.p.birthDate, today) : "Necunoscută"), AGE_GROUPS);
    case "seniority":
      return distribution(L, today, "Vechime", "Vechime", (r) => seniorityBand(r.c.startDate, today), SENIORITY_BANDS);
    case "cost_by_department":
      return costBy(L, today, period, range.months, "Cost pe departament", "Departament", deptOf);
    case "cost_by_center":
      return costBy(L, today, period, range.months, "Cost pe centru de cost", "Centru de cost", (r, k) => (r.c.costCenterId ? (k.center.get(r.c.costCenterId) ?? "—") : "Fără centru de cost"));
  }
}

/** The data of every element of a layout (HR only). */
export async function dashboardData(actor: LeaveActor, layout: DashboardLayout, today: IsoDate = todayIso()) {
  if (!actor.isHr) throw new AccessError();
  const L = loaders(actor, today);
  return Promise.all(layout.widgets.map(async (w) => ({ widget: w, def: widgetDef(w.key), data: await compute(w.key, actor, L, layout.period, today) })));
}

/** One element's data, for its Excel export. */
export async function widgetData(actor: LeaveActor, key: WidgetKey, period: DashboardPeriod, today: IsoDate = todayIso()) {
  if (!actor.isHr) throw new AccessError();
  return compute(key, actor, loaders(actor, today), period, today);
}


