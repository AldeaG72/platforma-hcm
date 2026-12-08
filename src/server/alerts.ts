import "server-only";
import { and, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { withContext } from "@/db/context";
import { alertSetting, contract, contractChange, employeeDocument, generatedDocument, leaveRequest, person, timesheetDay, workSchedule } from "@/db/schema";
import { alertSettingsFromForm, carryoverLeft, daysUntil, expirySeverity, resolveAlertSettings, sortAlerts, type Alert, type AlertKind, type AlertSettings } from "@/lib/alerts";
import { recordAudit } from "@/lib/audit";
import { FIELD_LABELS } from "@/lib/audit-labels";
import { addDays, formatRo, type IsoDate } from "@/lib/dates";
import { sickOriginalDue } from "@/lib/leave";
import { fullName } from "@/lib/personnel-labels";
import { ackOverview } from "./acknowledgements";
import { AccessError, annualBalanceIn, ensureLeaveSetup, teamMembers, type LeaveActor } from "./leave";
import { holidayCheckFor, todayIso, type Result } from "./personnel";

const profile = (personId: string, tab = "identity") => `/app/employees/${personId}?tab=${tab}`;

// ---------------------------------------------------------------- thresholds

/** The company's alert thresholds (defaults where HR set nothing). */
export async function getAlertSettings(companyId: string): Promise<AlertSettings> {
  return withContext({ companyId }, async (tx) => {
    const [row] = await tx.select().from(alertSetting).where(eq(alertSetting.companyId, companyId));
    return resolveAlertSettings(row?.settings);
  });
}

/** HR sets the thresholds and which kinds of alerts are on (Setări firmă → Alerte). */
export async function saveAlertSettings(actor: LeaveActor, form: { get(name: string): unknown }): Promise<Result> {
  if (!actor.isHr) throw new AccessError();
  const parsed = alertSettingsFromForm(form);
  if (!parsed.ok) return { ok: false, fieldErrors: parsed.fieldErrors };
  const settings = parsed.settings;
  await withContext({ companyId: actor.companyId }, async (tx) => {
    const [old] = await tx.select().from(alertSetting).where(eq(alertSetting.companyId, actor.companyId));
    await tx
      .insert(alertSetting)
      .values({ companyId: actor.companyId, settings, updatedByName: actor.audit.name })
      .onConflictDoUpdate({ target: alertSetting.companyId, set: { settings, updatedByName: actor.audit.name, updatedAt: new Date() } });
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "alert_setting.updated", entityType: "alert_setting", summary: "Pragurile alertelor", changes: { settings: { old: resolveAlertSettings(old?.settings), new: settings } } });
  });
  return { ok: true };
}

// ---------------------------------------------------------------- alerts

/**
 * Everything HR should act on (SPEC §6.20), most urgent first. Computed on
 * every request from the current data: there is nothing to dismiss, an alert
 * goes away once the underlying data is fixed (de confirmat).
 */
export async function companyAlerts(companyId: string, today: IsoDate = todayIso(), opts: { personIds?: Set<string>; settings?: AlertSettings } = {}): Promise<Alert[]> {
  const out: Alert[] = [];
  const cfg = opts.settings ?? (await getAlertSettings(companyId));
  const D = cfg.days;
  const sev = (date: IsoDate, k: keyof typeof D) => expirySeverity(date, today, D[k].notice, D[k].urgent);
  const wanted = (id: string | null) => !opts.personIds || (id !== null && opts.personIds.has(id));

  await withContext({ companyId }, async (tx) => {
    const active = await tx
      .select({ c: contract, lastName: person.lastName, firstName: person.firstName, p: person })
      .from(contract)
      .innerJoin(person, eq(person.id, contract.personId))
      .where(ne(contract.status, "terminated"));
    const activePeople = new Map(active.map((r) => [r.p.id, r.p]));

    // contract dates
    for (const { c, ...p } of active) {
      if (!wanted(c.personId)) continue;
      const name = fullName(p);
      const probation = c.probationEndDate && c.probationEndDate >= today ? sev(c.probationEndDate, "probation") : null;
      if (probation && c.probationEndDate)
        out.push({ kind: "probation", severity: probation, date: c.probationEndDate, personId: c.personId, name, text: `Se încheie perioada de probă (marca ${c.employeeNo})`, href: profile(c.personId, "contract") });
      if (c.endDate) {
        const level = sev(c.endDate, "contract_end");
        if (level && c.endDate >= addDays(today, -30))
          out.push({ kind: "contract_end", severity: level, date: c.endDate, personId: c.personId, name, text: c.endDate < today ? `Contractul pe durată determinată a expirat (marca ${c.employeeNo}) — prelungiți sau încetați` : `Expiră contractul pe durată determinată (marca ${c.employeeNo})`, href: profile(c.personId, "contract") });
      }
    }

    // identity documents and permits (people with an active contract only)
    for (const p of activePeople.values()) {
      if (!wanted(p.id)) continue;
      const name = fullName(p);
      const check = (kind: "id_expiry" | "permit_expiry", label: string, date: string | null) => {
        if (!date) return;
        const level = sev(date, "identity");
        if (level) out.push({ kind, severity: level, date, personId: p.id, name, text: date < today ? `${label} a expirat` : `${label} expiră`, href: profile(p.id) });
      };
      check("id_expiry", "Actul de identitate", p.idExpiresOn);
      check("permit_expiry", "Permisul de ședere", p.residencePermitExpiresOn);
      check("permit_expiry", "Avizul / permisul de muncă", p.workPermitExpiresOn);
    }

    // documents with an expiry date (fitness certificates and the like); only the latest of each title counts
    const horizon = addDays(today, D.document_expiry.notice);
    const docs = await tx
      .select({ id: employeeDocument.id, personId: employeeDocument.personId, title: employeeDocument.title, expiresOn: employeeDocument.expiresOn })
      .from(employeeDocument)
      .where(and(isNotNull(employeeDocument.expiresOn), sql`${employeeDocument.expiresOn} <= ${horizon}`));
    const later = await tx
      .select({ personId: employeeDocument.personId, title: employeeDocument.title, expiresOn: employeeDocument.expiresOn })
      .from(employeeDocument)
      .where(sql`${employeeDocument.expiresOn} > ${horizon}`);
    for (const d of docs) {
      const p = activePeople.get(d.personId);
      if (!p || !wanted(d.personId) || !d.expiresOn) continue;
      // a newer copy with the same title replaces the old one
      if (later.some((l) => l.personId === d.personId && l.title === d.title)) continue;
      if (docs.some((o) => o.id !== d.id && o.personId === d.personId && o.title === d.title && (o.expiresOn ?? "") > d.expiresOn!)) continue;
      const level = sev(d.expiresOn, "document_expiry");
      if (level) out.push({ kind: "document_expiry", severity: level, date: d.expiresOn, personId: d.personId, name: fullName(p), text: d.expiresOn < today ? `A expirat: ${d.title}` : `Expiră: ${d.title}`, href: profile(d.personId, "documents") });
    }

    // scheduled addenda applying soon
    const changes = await tx
      .select({ ch: contractChange, personId: contract.personId, employeeNo: contract.employeeNo })
      .from(contractChange)
      .innerJoin(contract, eq(contract.id, contractChange.contractId))
      .where(and(eq(contractChange.status, "scheduled"), sql`${contractChange.effectiveDate} <= ${addDays(today, D.addendum.notice)}`));
    const byAddendum = new Map<string, { personId: string; date: string; fields: string[]; label: string }>();
    for (const { ch, personId, employeeNo } of changes) {
      if (!wanted(personId) || !activePeople.has(personId)) continue;
      const key = `${ch.contractId}|${ch.effectiveDate}`;
      const e = byAddendum.get(key) ?? { personId, date: ch.effectiveDate, fields: [], label: ch.addendumNo ? `AA${ch.addendumNo} la contractul cu marca ${employeeNo}` : `Modificare la contractul cu marca ${employeeNo}` };
      e.fields.push((FIELD_LABELS[ch.field] ?? ch.field).toLowerCase());
      byAddendum.set(key, e);
    }
    for (const a of byAddendum.values())
      out.push({ kind: "addendum", severity: sev(a.date, "addendum") ?? "info", date: a.date, personId: a.personId, name: fullName(activePeople.get(a.personId)!), text: `${a.label} se aplică (${[...new Set(a.fields)].join(", ")})`, href: profile(a.personId, "contract") });

    // generated documents waiting for the signed copy
    const unsigned = await tx
      .select({ id: generatedDocument.id, title: generatedDocument.title, createdAt: generatedDocument.createdAt, personId: generatedDocument.personId, lastName: person.lastName, firstName: person.firstName })
      .from(generatedDocument)
      .innerJoin(person, eq(person.id, generatedDocument.personId))
      .where(eq(generatedDocument.status, "awaiting_signature"));
    for (const g of unsigned) {
      if (!wanted(g.personId)) continue;
      const created = g.createdAt.toISOString().slice(0, 10);
      out.push({ kind: "awaiting_signature", severity: daysUntil(today, created) > cfg.signatureUrgentAfter ? "warning" : "info", date: created, personId: g.personId, name: fullName(g), text: `Așteaptă copia semnată: ${g.title} (generat la ${formatRo(created)})`, href: `/app/documents/${g.id}` });
    }

    // medical certificates whose original was not handed in
    const setting = await ensureLeaveSetup(tx, companyId);
    const sick = await tx
      .select({ id: leaveRequest.id, endDate: leaveRequest.endDate, series: leaveRequest.sickSeries, no: leaveRequest.sickNumber, personId: contract.personId, lastName: person.lastName, firstName: person.firstName })
      .from(leaveRequest)
      .innerJoin(contract, eq(contract.id, leaveRequest.contractId))
      .innerJoin(person, eq(person.id, contract.personId))
      .where(and(isNotNull(leaveRequest.sickSeries), isNull(leaveRequest.sickOriginalReceivedOn), inArray(leaveRequest.status, ["approved", "pending_hr", "pending_manager"])));
    for (const s of sick) {
      if (!wanted(s.personId)) continue;
      const due = sickOriginalDue(s.endDate, setting.sickOriginalDay);
      if (today <= due) continue;
      out.push({ kind: "sick_original", severity: "danger", date: due, personId: s.personId, name: fullName(s), text: `Lipsește originalul certificatului medical ${s.series ?? ""} ${s.no ?? ""} (termen ${formatRo(due)})`.replace(/\s+/g, " "), href: `/app/leave/${s.id}` });
    }

    // work schedules: contracts without one, and individual schedules not filled in for this month
    const month = today.slice(0, 7);
    const monthEnd = `${month}-31`;
    const kinds = new Map((await tx.select({ id: workSchedule.id, kind: workSchedule.kind }).from(workSchedule)).map((w) => [w.id, w.kind]));
    const individual = active.filter(({ c }) => c.workScheduleId && kinds.get(c.workScheduleId) === "individual").map(({ c }) => c.id);
    const planned = new Set(
      individual.length
        ? (
            await tx
              .selectDistinct({ id: timesheetDay.contractId })
              .from(timesheetDay)
              .where(and(inArray(timesheetDay.contractId, individual), sql`${timesheetDay.date} between ${`${month}-01`} and ${monthEnd}`, sql`coalesce(${timesheetDay.planHours}, 0) > 0`))
          ).map((r) => r.id)
        : [],
    );
    for (const { c, ...p } of active) {
      if (!wanted(c.personId) || c.startDate > monthEnd) continue;
      if (!c.workScheduleId)
        out.push({ kind: "schedule_missing", severity: "warning", date: null, personId: c.personId, name: fullName(p), text: `Contractul nu are program de lucru; pontajul se calculează implicit luni–vineri (marca ${c.employeeNo})`, href: profile(c.personId, "schedule") });
      else if (kinds.get(c.workScheduleId) === "individual" && !planned.has(c.id))
        out.push({ kind: "schedule_missing", severity: "warning", date: null, personId: c.personId, name: fullName(p), text: `Programul individual pe ${month.slice(5)}.${month.slice(0, 4)} nu este completat; pontajul arată 0 ore (marca ${c.employeeNo})`, href: `/app/timesheet/${month}/${c.id}` });
    }

    // annual leave: negative balances and carried-over days about to expire
    const isHoliday = await holidayCheckFor(tx);
    const year = Number(today.slice(0, 4));
    for (const { c, ...p } of active) {
      if (!wanted(c.personId)) continue;
      const b = await annualBalanceIn(tx, c, year, today, { rounding: setting.rounding, carryoverMonths: setting.carryoverMonths, isHoliday });
      const name = fullName(p);
      if (b.remainingYear < 0)
        out.push({ kind: "negative_leave", severity: "warning", date: null, personId: c.personId, name, text: `Sold CO negativ: ${b.remainingYear} zile în ${year} (marca ${c.employeeNo})`, href: profile(c.personId, "leave") });
      const left = carryoverLeft(b);
      const carry = left > 0 && b.carryoverExpiresOn && b.carryoverExpiresOn >= today ? sev(b.carryoverExpiresOn, "carryover_expiry") : null;
      if (carry && b.carryoverExpiresOn)
        out.push({ kind: "carryover_expiry", severity: carry, date: b.carryoverExpiresOn, personId: c.personId, name, text: `${left} ${left === 1 ? "zi reportată expiră" : "zile reportate expiră"} (marca ${c.employeeNo})`, href: profile(c.personId, "leave") });
    }
  });

  // acknowledgements not confirmed, grouped by person
  const acks = (await ackOverview(companyId)).filter((r) => r.status !== "confirmed" && wanted(r.personId));
  const byPerson = new Map<string, { name: string; titles: string[]; outdated: boolean }>();
  for (const r of acks) {
    const e = byPerson.get(r.personId) ?? { name: r.name, titles: [], outdated: false };
    e.titles.push(r.title);
    e.outdated ||= r.status === "outdated";
    byPerson.set(r.personId, e);
  }
  for (const [personId, e] of byPerson)
    out.push({ kind: "ack_pending", severity: "info", date: null, personId, name: e.name, text: `Neconfirmat: ${e.titles.join(", ")}${e.outdated ? " (versiune nouă)" : ""}`, href: "/app/acknowledgements" });

  return sortAlerts(out.filter((a) => cfg.enabled[a.kind]));
}

/** HR only. */
export async function hrAlerts(actor: LeaveActor, today: IsoDate = todayIso()) {
  if (!actor.isHr) throw new AccessError();
  return companyAlerts(actor.companyId, today);
}

/** What the manager sees about the people under them, by the visibility rules HR set (Setări → Vizibilitate manageri). */
function teamKinds(allowed: Set<string>): Set<AlertKind> {
  const kinds = new Set<AlertKind>(["probation", "contract_end", "document_expiry", "addendum", "ack_pending", "negative_leave", "carryover_expiry", "schedule_missing"]);
  if (allowed.has("identity")) {
    kinds.add("id_expiry");
    kinds.add("permit_expiry");
  }
  if (allowed.has("medical")) kinds.add("sick_original");
  return kinds;
}

const OWN_LINK: Partial<Record<AlertKind, string>> = {
  negative_leave: "/app/me/requests",
  carryover_expiry: "/app/me/requests",
  ack_pending: "/app/me/documents",
  document_expiry: "/app/me/documents",
  id_expiry: "/app/me/profile",
  permit_expiry: "/app/me/profile",
  sick_original: "/app/me/requests",
};

/**
 * Alerts for a manager (SPEC §6.20): only about themselves and the people
 * under them (directly or through their managers), nobody else. About the team
 * they see what concerns running it; identity documents and medical details
 * only if HR allowed them in the manager visibility rules, salaries never
 * (an addendum shows without its fields unless salary is allowed).
 */
export async function managerAlerts(actor: LeaveActor, today: IsoDate = todayIso()) {
  if (!actor.personId) return [];
  const { members, allowed } = await teamMembers(actor, today);
  const team = new Set(members.map((m) => m.personId));
  team.delete(actor.personId);
  const ids = new Set([...team, actor.personId]);
  const kinds = teamKinds(allowed);
  const all = await companyAlerts(actor.companyId, today, { personIds: ids });
  return all
    .filter((a) => a.personId === actor.personId ? a.kind !== "awaiting_signature" : kinds.has(a.kind))
    .map((a) => {
      if (a.personId === actor.personId) return { ...a, name: `${a.name} (dvs.)`, href: OWN_LINK[a.kind] ?? "/app/me" };
      let text = a.text;
      if (a.kind === "document_expiry" && !allowed.has("medical")) text = a.date && a.date < today ? "A expirat un document din dosar (ex. fișa de aptitudine)" : "Expiră un document din dosar (ex. fișa de aptitudine)";
      if (a.kind === "addendum" && !allowed.has("salary")) text = text.replace(/ \(.*\)$/, "");
      if (a.kind === "ack_pending") text = "Nu a confirmat toate documentele de luat la cunoștință";
      return { ...a, text, href: a.kind === "schedule_missing" ? "/app/team/hours" : "/app/team" };
    });
}
