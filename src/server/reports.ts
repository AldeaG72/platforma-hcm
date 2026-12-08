import "server-only";
import ExcelJS from "exceljs";
import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { withContext, type Tx } from "@/db/context";
import {
  company,
  contract,
  contractChange,
  costCenter,
  department,
  documentRequest,
  documentRequestType,
  leaveRequest,
  leaveType,
  person,
  termination,
  timesheetDay,
  workPoint,
} from "@/db/schema";
import { ACK_STATUS_LABELS } from "@/lib/acknowledgements";
import { recordAudit } from "@/lib/audit";
import { FIELD_LABELS } from "@/lib/audit-labels";
import { formatRo, type IsoDate } from "@/lib/dates";
import { TERMINATION_CATEGORY_LABELS, type TerminationCategory } from "@/lib/employment-events";
import { REQUEST_STATUS_LABELS, type RequestStatus } from "@/lib/payroll";
import { DURATION_LABELS, fullName, GENDER_LABELS, WORK_MODE_LABELS } from "@/lib/personnel-labels";
import { activeOn, AGE_GROUPS, ageGroup, fullYears, REPORTS, SENIORITY_BANDS, seniorityBand, turnoverRate, type ReportKey, type ReportParams } from "@/lib/reports";
import { monthNameRo } from "@/lib/timesheet";
import { ackOverview } from "./acknowledgements";
import { AccessError, annualBalanceIn, ensureLeaveSetup, type LeaveActor } from "./leave";
import { holidayCheckFor, todayIso, upcomingExpiries } from "./personnel";
import { getTimesheet } from "./timesheet";

export type Cell = string | number | null;
export type ReportColumn = { key: string; header: string; width?: number; kind?: "text" | "date" | "number" | "percent" };
export type ReportSheet = { name: string; columns: ReportColumn[]; rows: Record<string, Cell>[] };
export type ReportData = { title: string; subtitle: string; sheets: ReportSheet[] };

const col = (key: string, header: string, width = 16, kind: ReportColumn["kind"] = "text"): ReportColumn => ({ key, header, width, kind });

/** Count per label, in a fixed order, with the share of the total. */
function distribution(name: string, header: string, labels: readonly string[], values: string[]): ReportSheet {
  const total = values.length;
  const extra = [...new Set(values.filter((v) => !labels.includes(v)))].sort((a, b) => a.localeCompare(b, "ro"));
  return {
    name,
    columns: [col("label", header, 28), col("count", "Număr", 10, "number"), col("share", "Procent", 10, "percent")],
    rows: [...labels, ...extra].map((label) => {
      const n = values.filter((v) => v === label).length;
      return { label, count: n, share: total ? n / total : 0 };
    }),
  };
}

// ---------------------------------------------------------------- shared lookups

async function lookups(tx: Tx) {
  const [depts, points, centers, people] = await Promise.all([
    tx.select({ id: department.id, name: department.name }).from(department),
    tx.select({ id: workPoint.id, name: workPoint.name }).from(workPoint),
    tx.select({ id: costCenter.id, name: costCenter.name }).from(costCenter),
    tx.select({ id: person.id, lastName: person.lastName, firstName: person.firstName }).from(person),
  ]);
  const m = <T extends { id: string; name: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r.name]));
  return { dept: m(depts), point: m(points), center: m(centers), personName: new Map(people.map((p) => [p.id, fullName(p)])) };
}

/** Every contract with its person and its termination date (if any). */
async function contractsWithEnd(tx: Tx) {
  const rows = await tx.select({ c: contract, p: person }).from(contract).innerJoin(person, eq(person.id, contract.personId)).orderBy(asc(person.lastName), asc(person.firstName), asc(contract.employeeNo));
  const ends = await tx.select({ contractId: termination.contractId, date: termination.terminationDate, category: termination.category, basis: termination.legalBasis }).from(termination);
  const endOf = new Map(ends.map((e) => [e.contractId, e]));
  return rows.map((r) => ({ ...r, end: endOf.get(r.c.id) ?? null }));
}

// ---------------------------------------------------------------- the reports

async function activeRegister(tx: Tx, { date }: ReportParams): Promise<ReportData> {
  const on = date!;
  const lk = await lookups(tx);
  const rows = (await contractsWithEnd(tx)).filter((r) => activeOn(r.c, r.end?.date ?? null, on));
  return {
    title: "Registrul angajaților activi",
    subtitle: `La data de ${formatRo(on)} · ${rows.length} contracte`,
    sheets: [
      {
        name: "Angajați activi",
        columns: [
          col("employeeNo", "Marca", 9),
          col("name", "Nume și prenume", 26),
          col("department", "Departament", 18),
          col("jobTitle", "Funcția", 22),
          col("corCode", "Cod COR", 10),
          col("manager", "Manager", 22),
          col("costCenter", "Centru de cost", 16),
          col("workPoint", "Punct de lucru", 18),
          col("startDate", "Data angajării", 13, "date"),
          col("duration", "Durata", 13),
          col("endDate", "Data de sfârșit", 13, "date"),
          col("norm", "Normă (ore/zi)", 11, "number"),
          col("workMode", "Mod de lucru", 12),
        ],
        rows: rows.map(({ c, p }) => ({
          employeeNo: c.employeeNo,
          name: fullName(p),
          department: c.departmentId ? (lk.dept.get(c.departmentId) ?? null) : null,
          jobTitle: c.jobTitle,
          corCode: c.corCode,
          manager: c.managerPersonId ? (lk.personName.get(c.managerPersonId) ?? null) : null,
          costCenter: c.costCenterId ? (lk.center.get(c.costCenterId) ?? null) : null,
          workPoint: c.workPointId ? (lk.point.get(c.workPointId) ?? null) : null,
          startDate: c.startDate,
          duration: DURATION_LABELS[c.durationType],
          endDate: c.endDate,
          norm: Number(c.hoursPerDay),
          workMode: WORK_MODE_LABELS[c.workMode as keyof typeof WORK_MODE_LABELS] ?? c.workMode,
        })),
      },
    ],
  };
}

async function turnover(tx: Tx, { from, to }: ReportParams): Promise<ReportData> {
  const lk = await lookups(tx);
  const all = await contractsWithEnd(tx);
  const startCount = all.filter((r) => activeOn(r.c, r.end?.date ?? null, from!)).length;
  const endCount = all.filter((r) => activeOn(r.c, r.end?.date ?? null, to!)).length;
  const hires = all.filter((r) => r.c.startDate >= from! && r.c.startDate <= to!);
  const exits = all.filter((r) => r.end && r.end.date >= from! && r.end.date <= to!);
  const cat = (r: (typeof exits)[number]) => r.end!.category as TerminationCategory;
  const deptName = (id: string | null) => (id ? (lk.dept.get(id) ?? "—") : "Fără departament");
  const depts = [...new Set([...hires, ...exits].map((r) => deptName(r.c.departmentId)))].sort((a, b) => a.localeCompare(b, "ro"));
  const n = (k: TerminationCategory) => exits.filter((r) => cat(r) === k).length;
  return {
    title: "Fluctuația de personal",
    subtitle: `${formatRo(from!)} – ${formatRo(to!)}`,
    sheets: [
      {
        name: "Sumar",
        columns: [col("label", "Indicator", 40), col("value", "Valoare", 12, "number")],
        rows: [
          { label: `Contracte active la ${formatRo(from!)}`, value: startCount },
          { label: `Contracte active la ${formatRo(to!)}`, value: endCount },
          { label: "Intrări (angajări)", value: hires.length },
          { label: "Ieșiri (încetări)", value: exits.length },
          { label: "— voluntare", value: n("voluntary") },
          { label: "— inițiate de angajator", value: n("employer") },
          { label: "— de drept", value: n("law") },
          { label: "Rata fluctuației (%) = ieșiri / efectiv mediu", value: turnoverRate(exits.length, startCount, endCount) },
        ],
      },
      {
        name: "Pe departamente",
        columns: [col("department", "Departament", 24), col("hires", "Intrări", 9, "number"), col("exits", "Ieșiri", 9, "number"), col("voluntary", "Voluntare", 10, "number"), col("employer", "Angajator", 10, "number"), col("law", "De drept", 10, "number")],
        rows: depts.map((d) => {
          const ex = exits.filter((r) => deptName(r.c.departmentId) === d);
          return { department: d, hires: hires.filter((r) => deptName(r.c.departmentId) === d).length, exits: ex.length, voluntary: ex.filter((r) => cat(r) === "voluntary").length, employer: ex.filter((r) => cat(r) === "employer").length, law: ex.filter((r) => cat(r) === "law").length };
        }),
      },
      {
        name: "Ieșiri pe vechime",
        columns: [col("band", "Vechime la plecare", 20), col("exits", "Ieșiri", 9, "number"), col("voluntary", "Voluntare", 10, "number"), col("employer", "Angajator", 10, "number"), col("law", "De drept", 10, "number")],
        rows: SENIORITY_BANDS.map((b) => {
          const ex = exits.filter((r) => seniorityBand(r.c.startDate, r.end!.date) === b);
          return { band: b, exits: ex.length, voluntary: ex.filter((r) => cat(r) === "voluntary").length, employer: ex.filter((r) => cat(r) === "employer").length, law: ex.filter((r) => cat(r) === "law").length };
        }),
      },
      {
        name: "Intrări",
        columns: [col("employeeNo", "Marca", 9), col("name", "Nume și prenume", 26), col("department", "Departament", 18), col("jobTitle", "Funcția", 22), col("startDate", "Data angajării", 13, "date"), col("duration", "Durata", 13)],
        rows: hires.map(({ c, p }) => ({ employeeNo: c.employeeNo, name: fullName(p), department: deptName(c.departmentId), jobTitle: c.jobTitle, startDate: c.startDate, duration: DURATION_LABELS[c.durationType] })),
      },
      {
        name: "Ieșiri",
        columns: [col("employeeNo", "Marca", 9), col("name", "Nume și prenume", 26), col("department", "Departament", 18), col("jobTitle", "Funcția", 22), col("startDate", "Data angajării", 13, "date"), col("endDate", "Data încetării", 13, "date"), col("seniority", "Vechime (ani)", 11, "number"), col("category", "Tip", 20), col("basis", "Temei legal", 30)],
        rows: exits.map(({ c, p, end }) => ({ employeeNo: c.employeeNo, name: fullName(p), department: deptName(c.departmentId), jobTitle: c.jobTitle, startDate: c.startDate, endDate: end!.date, seniority: fullYears(c.startDate, end!.date), category: TERMINATION_CATEGORY_LABELS[end!.category as TerminationCategory], basis: end!.basis })),
      },
    ],
  };
}

async function leaveReport(tx: Tx, companyId: string, { year }: ReportParams, today: IsoDate): Promise<ReportData> {
  const y = year!;
  const lk = await lookups(tx);
  const setting = await ensureLeaveSetup(tx, companyId);
  const isHoliday = await holidayCheckFor(tx);
  const contracts = (await contractsWithEnd(tx)).filter((r) => r.c.startDate <= `${y}-12-31` && (!r.end || r.end.date >= `${y}-01-01`));
  const ids = contracts.map((r) => r.c.id);
  const others = ids.length
    ? await tx
        .select({ contractId: leaveRequest.contractId, code: leaveType.code, kind: leaveType.kind, days: leaveRequest.days })
        .from(leaveRequest)
        .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
        .where(and(inArray(leaveRequest.contractId, ids), eq(leaveRequest.status, "approved"), ne(leaveType.kind, "annual"), gte(leaveRequest.startDate, `${y}-01-01`), lte(leaveRequest.startDate, `${y}-12-31`)))
    : [];
  const unexcused = ids.length
    ? await tx
        .select({ contractId: timesheetDay.contractId })
        .from(timesheetDay)
        .where(and(inArray(timesheetDay.contractId, ids), eq(timesheetDay.code, "NE"), gte(timesheetDay.date, `${y}-01-01`), lte(timesheetDay.date, `${y}-12-31`)))
    : [];
  const sum = (cid: string, pred: (o: (typeof others)[number]) => boolean) => others.filter((o) => o.contractId === cid && pred(o)).reduce((s, o) => s + o.days, 0);
  const asOf = today < `${y}-12-31` ? today : `${y}-12-31`;
  const rows: Record<string, Cell>[] = [];
  for (const { c, p } of contracts) {
    const b = await annualBalanceIn(tx, c, y, asOf, { rounding: setting.rounding, carryoverMonths: setting.carryoverMonths, isHoliday });
    rows.push({
      employeeNo: c.employeeNo,
      name: fullName(p),
      department: c.departmentId ? (lk.dept.get(c.departmentId) ?? null) : null,
      right: b.right,
      carryover: b.carryover,
      carryoverExpired: b.carryoverExpired,
      taken: b.taken,
      planned: b.planned,
      remaining: b.remainingYear,
      cm: sum(c.id, (o) => o.code === "CM"),
      cfp: sum(c.id, (o) => o.code === "CFP"),
      otherDays: sum(c.id, (o) => o.code !== "CM" && o.code !== "CFP"),
      unexcused: unexcused.filter((u) => u.contractId === c.id).length,
    });
  }
  return {
    title: "Absenteism și concedii",
    subtitle: `Anul ${y} · situația la ${formatRo(asOf)} · valoarea provizionului în bani se calculează din statele aprobate`,
    sheets: [
      {
        name: `Concedii ${y}`,
        columns: [
          col("employeeNo", "Marca", 9),
          col("name", "Nume și prenume", 26),
          col("department", "Departament", 18),
          col("right", "CO cuvenit", 10, "number"),
          col("carryover", "CO reportat", 10, "number"),
          col("carryoverExpired", "Report expirat", 10, "number"),
          col("taken", "CO efectuat", 10, "number"),
          col("planned", "CO planificat", 10, "number"),
          col("remaining", "CO rămas", 10, "number"),
          col("cm", "Zile CM", 9, "number"),
          col("cfp", "Zile CFP", 9, "number"),
          col("otherDays", "Alte concedii (zile)", 12, "number"),
          col("unexcused", "Absențe nemotivate", 12, "number"),
        ],
        rows,
      },
    ],
  };
}

async function timesheetReport(actor: LeaveActor, { month }: ReportParams): Promise<ReportData> {
  const { sheet, rows } = await getTimesheet(actor, month!);
  return {
    title: "Pontaj și ore suplimentare",
    subtitle: `${monthNameRo(month!)} · pontaj ${sheet.status === "validated" ? "validat" : "deschis (poate încă să se modifice)"}`,
    sheets: [
      {
        name: "Pontaj",
        columns: [
          col("employeeNo", "Marca", 9),
          col("name", "Nume și prenume", 26),
          col("department", "Departament", 18),
          col("normHours", "Ore normă", 10, "number"),
          col("workedHours", "Ore lucrate", 10, "number"),
          col("night", "Ore de noapte", 10, "number"),
          col("weekendHoliday", "Ore weekend / sărbători", 12, "number"),
          col("overtimeTimeOff", "Ore supl. compensate", 12, "number"),
          col("overtimePaid", "Ore supl. plătite", 12, "number"),
          col("co", "Zile CO", 8, "number"),
          col("cm", "Zile CM", 8, "number"),
          col("unexcused", "Nemotivate", 10, "number"),
        ],
        rows: rows.map((r) => ({
          employeeNo: r.employeeNo,
          name: r.name,
          department: r.departmentName,
          normHours: r.totals.normHours,
          workedHours: r.totals.workedHours,
          night: r.totals.night,
          weekendHoliday: r.totals.weekendHoliday,
          overtimeTimeOff: r.totals.overtimeTimeOff,
          overtimePaid: r.totals.overtimePaid,
          co: r.totals.codes.CO ?? 0,
          cm: r.totals.codes.CM ?? 0,
          unexcused: r.totals.unexcused,
        })),
      },
    ],
  };
}

async function demographics(tx: Tx, { date }: ReportParams): Promise<ReportData> {
  const on = date!;
  const lk = await lookups(tx);
  const active = (await contractsWithEnd(tx)).filter((r) => activeOn(r.c, r.end?.date ?? null, on));
  // one row per person: the earliest active contract gives the seniority
  const byPerson = new Map<string, (typeof active)[number]>();
  for (const r of active) {
    const cur = byPerson.get(r.p.id);
    if (!cur || r.c.startDate < cur.c.startDate) byPerson.set(r.p.id, r);
  }
  const people = [...byPerson.values()];
  const ages = people.filter((r) => r.p.birthDate).map((r) => ageGroup(r.p.birthDate!, on));
  return {
    title: "Demografie",
    subtitle: `La data de ${formatRo(on)} · ${people.length} persoane cu contract activ`,
    sheets: [
      distribution("Vârstă", "Grupa de vârstă", AGE_GROUPS, ages),
      distribution("Gen", "Gen", Object.values(GENDER_LABELS), people.map((r) => (r.p.gender ? GENDER_LABELS[r.p.gender] : "Necompletat"))),
      distribution("Educație", "Nivel de educație", [], people.map((r) => r.p.educationLevel || "Necompletat")),
      distribution("Vechime", "Vechime în firmă", SENIORITY_BANDS, people.map((r) => seniorityBand(r.c.startDate, on))),
      distribution("Departamente", "Departament", [], people.map((r) => (r.c.departmentId ? (lk.dept.get(r.c.departmentId) ?? "—") : "Fără departament"))),
      {
        name: "Detaliu",
        columns: [col("name", "Nume și prenume", 26), col("age", "Vârstă", 8, "number"), col("gender", "Gen", 10), col("education", "Educație", 22), col("seniority", "Vechime (ani)", 11, "number"), col("department", "Departament", 18)],
        rows: people.map(({ p, c }) => ({ name: fullName(p), age: p.birthDate ? fullYears(p.birthDate, on) : null, gender: p.gender ? GENDER_LABELS[p.gender] : null, education: p.educationLevel, seniority: fullYears(c.startDate, on), department: c.departmentId ? (lk.dept.get(c.departmentId) ?? null) : null })),
      },
    ],
  };
}

async function expiries(companyId: string, { horizon }: ReportParams, today: IsoDate): Promise<ReportData> {
  const items = await upcomingExpiries(companyId, today, horizon);
  return {
    title: "Expirări",
    subtitle: `${formatRo(today)} + ${horizon} de zile`,
    sheets: [
      {
        name: "Expirări",
        columns: [col("date", "Data", 12, "date"), col("name", "Nume și prenume", 26), col("what", "Ce expiră", 50)],
        rows: items.map((i) => ({ date: i.date, name: i.name, what: i.what })),
      },
    ],
  };
}

async function history(tx: Tx, { from, to }: ReportParams): Promise<ReportData> {
  const lk = await lookups(tx);
  const rows = await tx
    .select({ ch: contractChange, employeeNo: contract.employeeNo, lastName: person.lastName, firstName: person.firstName })
    .from(contractChange)
    .innerJoin(contract, eq(contract.id, contractChange.contractId))
    .innerJoin(person, eq(person.id, contract.personId))
    .where(and(gte(contractChange.effectiveDate, from!), lte(contractChange.effectiveDate, to!)))
    .orderBy(asc(contractChange.effectiveDate), asc(person.lastName));
  const value = (field: string, v: string | null) => {
    if (!v) return v;
    if (field === "departmentId") return lk.dept.get(v) ?? v;
    if (field === "workPointId") return lk.point.get(v) ?? v;
    if (field === "costCenterId") return lk.center.get(v) ?? v;
    if (field === "managerPersonId") return lk.personName.get(v) ?? v;
    return v;
  };
  return {
    title: "Istoric modificări de contract",
    subtitle: `${formatRo(from!)} – ${formatRo(to!)} · ${rows.length} modificări`,
    sheets: [
      {
        name: "Modificări",
        columns: [col("date", "Data aplicării", 13, "date"), col("employeeNo", "Marca", 9), col("name", "Nume și prenume", 26), col("field", "Câmp", 22), col("old", "Valoare veche", 20), col("new", "Valoare nouă", 20), col("addendum", "Act adițional", 11), col("reason", "Motiv", 26), col("status", "Stare", 11), col("by", "Operat de", 18)],
        rows: rows.map((r) => ({
          date: r.ch.effectiveDate,
          employeeNo: r.employeeNo,
          name: fullName(r),
          field: FIELD_LABELS[r.ch.field] ?? r.ch.field,
          old: value(r.ch.field, r.ch.oldValue),
          new: value(r.ch.field, r.ch.newValue),
          addendum: r.ch.addendumNo ? `AA${r.ch.addendumNo}` : null,
          reason: r.ch.reason,
          status: r.ch.status === "scheduled" ? "Programată" : "Aplicată",
          by: r.ch.createdByName,
        })),
      },
    ],
  };
}

async function requests(tx: Tx, { from, to }: ReportParams): Promise<ReportData> {
  const rows = await tx
    .select({ r: documentRequest, typeName: documentRequestType.name, employeeNo: contract.employeeNo, lastName: person.lastName, firstName: person.firstName })
    .from(documentRequest)
    .innerJoin(documentRequestType, eq(documentRequestType.id, documentRequest.typeId))
    .innerJoin(person, eq(person.id, documentRequest.personId))
    .innerJoin(contract, eq(contract.id, documentRequest.contractId))
    .orderBy(asc(documentRequest.createdAt));
  const inPeriod = rows.filter((r) => {
    const d = r.r.createdAt.toISOString().slice(0, 10);
    return d >= from! && d <= to!;
  });
  return {
    title: "Lista solicitărilor",
    subtitle: `${formatRo(from!)} – ${formatRo(to!)} · ${inPeriod.length} solicitări`,
    sheets: [
      {
        name: "Solicitări",
        columns: [col("createdAt", "Data", 12, "date"), col("employeeNo", "Marca", 9), col("name", "Nume și prenume", 26), col("type", "Tip document", 26), col("purpose", "Scop", 24), col("status", "Stare", 18), col("registerNo", "Nr. înregistrare", 13), col("registerDate", "Data înregistrării", 13, "date"), col("updatedAt", "Ultima modificare", 13, "date")],
        rows: inPeriod.map(({ r, typeName, employeeNo, ...p }) => ({
          createdAt: r.createdAt.toISOString().slice(0, 10),
          employeeNo,
          name: fullName(p),
          type: typeName,
          purpose: r.purpose,
          status: REQUEST_STATUS_LABELS[r.status as RequestStatus] ?? r.status,
          registerNo: r.registerNo,
          registerDate: r.registerDate,
          updatedAt: r.updatedAt.toISOString().slice(0, 10),
        })),
      },
    ],
  };
}

async function acknowledgements(companyId: string): Promise<ReportData> {
  const rows = await ackOverview(companyId);
  return {
    title: "Confirmări de luat la cunoștință",
    subtitle: `Documentele active, versiunea curentă · ${rows.filter((r) => r.status === "confirmed").length} din ${rows.length} confirmări`,
    sheets: [
      {
        name: "Confirmări",
        columns: [col("title", "Document", 28), col("kind", "Tip", 16), col("version", "Versiune", 9, "number"), col("employeeNos", "Marca", 9), col("name", "Nume și prenume", 26), col("departments", "Departament", 18), col("status", "Stare", 22), col("acknowledgedAt", "Confirmat la", 18), col("minutes", "Timp pe document (min)", 12, "number")],
        rows: rows.map((r) => ({
          title: r.title,
          kind: r.kindLabel,
          version: r.version,
          employeeNos: r.employeeNos,
          name: r.name,
          departments: r.departments,
          status: ACK_STATUS_LABELS[r.status],
          acknowledgedAt: r.acknowledgedAt ? r.acknowledgedAt.toLocaleString("ro-RO", { timeZone: "Europe/Bucharest" }) : null,
          minutes: r.secondsSpent === null ? null : Math.round((r.secondsSpent / 60) * 10) / 10,
        })),
      },
    ],
  };
}

/** The data behind a report (HR only). Also used by the dashboard export. */
export async function reportData(actor: LeaveActor, key: ReportKey, params: ReportParams, today: IsoDate = todayIso()): Promise<ReportData> {
  if (!actor.isHr) throw new AccessError();
  switch (key) {
    case "timesheet":
      return timesheetReport(actor, params);
    case "expiries":
      return expiries(actor.companyId, params, today);
    case "acknowledgements":
      return acknowledgements(actor.companyId);
    default:
      return withContext({ companyId: actor.companyId }, (tx) => {
        if (key === "active_register") return activeRegister(tx, params);
        if (key === "turnover") return turnover(tx, params);
        if (key === "leave") return leaveReport(tx, actor.companyId, params, today);
        if (key === "demographics") return demographics(tx, params);
        if (key === "history") return history(tx, params);
        return requests(tx, params);
      });
  }
}

// ---------------------------------------------------------------- Excel

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** One workbook: a title block per sheet, a filterable header, dates as real dates. */
export async function toWorkbook(data: ReportData, companyName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Platforma HCM";
  const used = new Set<string>();
  for (const s of data.sheets) {
    let name = s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
    for (let i = 2; used.has(name); i++) name = `${s.name.slice(0, 28)} ${i}`;
    used.add(name);
    const ws = wb.addWorksheet(name);
    ws.getCell("A1").value = companyName;
    ws.getCell("A1").font = { bold: true };
    ws.getCell("A2").value = data.title;
    ws.getCell("A2").font = { bold: true, size: 14 };
    ws.getCell("A3").value = data.subtitle;
    ws.getCell("A3").font = { italic: true, color: { argb: "FF555555" } };
    const head = ws.getRow(5);
    s.columns.forEach((c, i) => {
      head.getCell(i + 1).value = c.header;
      ws.getColumn(i + 1).width = c.width ?? 16;
    });
    head.font = { bold: true };
    head.alignment = { wrapText: true, vertical: "middle" };
    head.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };
      cell.border = { bottom: { style: "thin" } };
    });
    s.rows.forEach((r, ri) => {
      const row = ws.getRow(6 + ri);
      s.columns.forEach((c, ci) => {
        const v = r[c.key];
        const cell = row.getCell(ci + 1);
        if (v === null || v === undefined || v === "") return;
        if (c.kind === "date" && typeof v === "string" && DATE_RE.test(v)) {
          cell.value = new Date(`${v}T00:00:00Z`);
          cell.numFmt = "dd.mm.yyyy";
        } else if (c.kind === "percent" && typeof v === "number") {
          cell.value = v;
          cell.numFmt = "0.0%";
        } else cell.value = v;
      });
    });
    if (s.columns.length) ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + Math.max(s.rows.length, 0), column: s.columns.length } };
    ws.views = [{ state: "frozen", ySplit: 5 }];
    if (!s.rows.length) ws.getCell("A6").value = "Nu există date pentru perioada aleasă.";
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function reportFileName(data: ReportData, suffix = "") {
  const base = data.title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  return `${base}${suffix ? `_${suffix}` : ""}.xlsx`;
}

/** Builds the Excel of a report and records who exported what (SPEC §6.17, §9). */
export async function exportReport(actor: LeaveActor, key: ReportKey, params: ReportParams, today: IsoDate = todayIso()) {
  const data = await reportData(actor, key, params, today);
  const companyName = await withContext({ companyId: actor.companyId }, async (tx) => {
    const [co] = await tx.select({ name: company.name }).from(company).where(eq(company.id, actor.companyId));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "report.exported", entityType: "report", summary: `${data.title} (${data.subtitle})`, changes: { params: { old: null, new: params } } });
    return co?.name ?? "";
  });
  const suffix = params.date ?? params.month ?? (params.year ? String(params.year) : params.from ? `${params.from}_${params.to}` : today);
  return { bytes: await toWorkbook(data, companyName), fileName: reportFileName(data, suffix) };
}

export { REPORTS };
