import "server-only";
import { and, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { withContext } from "@/db/context";
import { contract, contractChange, employeeDocument, generatedDocument, leaveRequest, person } from "@/db/schema";
import { carryoverLeft, daysUntil, expirySeverity, MANAGER_ALERT_KINDS, sortAlerts, type Alert } from "@/lib/alerts";
import { FIELD_LABELS } from "@/lib/audit-labels";
import { addDays, formatRo, type IsoDate } from "@/lib/dates";
import { sickOriginalDue } from "@/lib/leave";
import { fullName } from "@/lib/personnel-labels";
import { ackOverview } from "./acknowledgements";
import { AccessError, annualBalanceIn, ensureLeaveSetup, teamMembers, type LeaveActor } from "./leave";
import { holidayCheckFor, todayIso } from "./personnel";

const profile = (personId: string, tab = "identity") => `/app/employees/${personId}?tab=${tab}`;

/**
 * Everything HR should act on (SPEC §6.20), most urgent first. Computed on
 * every request from the current data: there is nothing to dismiss, an alert
 * goes away once the underlying data is fixed (de confirmat).
 */
export async function companyAlerts(companyId: string, today: IsoDate = todayIso(), opts: { personIds?: Set<string> } = {}): Promise<Alert[]> {
  const out: Alert[] = [];
  const horizon = addDays(today, 60);
  const soon = addDays(today, 45);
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
      if (c.probationEndDate && c.probationEndDate >= today && c.probationEndDate <= soon)
        out.push({ kind: "probation", severity: daysUntil(c.probationEndDate, today) <= 15 ? "warning" : "info", date: c.probationEndDate, personId: c.personId, name, text: `Se încheie perioada de probă (marca ${c.employeeNo})`, href: profile(c.personId, "contract") });
      if (c.endDate) {
        const sev = expirySeverity(c.endDate, today, 45, 15);
        if (sev && c.endDate >= addDays(today, -30))
          out.push({ kind: "contract_end", severity: sev, date: c.endDate, personId: c.personId, name, text: c.endDate < today ? `Contractul pe durată determinată a expirat (marca ${c.employeeNo}) — prelungiți sau încetați` : `Expiră contractul pe durată determinată (marca ${c.employeeNo})`, href: profile(c.personId, "contract") });
      }
    }

    // identity documents and permits (people with an active contract only)
    for (const p of activePeople.values()) {
      if (!wanted(p.id)) continue;
      const name = fullName(p);
      const check = (kind: "id_expiry" | "permit_expiry", label: string, date: string | null) => {
        if (!date) return;
        const sev = expirySeverity(date, today);
        if (sev) out.push({ kind, severity: sev, date, personId: p.id, name, text: date < today ? `${label} a expirat` : `${label} expiră`, href: profile(p.id) });
      };
      check("id_expiry", "Actul de identitate", p.idExpiresOn);
      check("permit_expiry", "Permisul de ședere", p.residencePermitExpiresOn);
      check("permit_expiry", "Avizul / permisul de muncă", p.workPermitExpiresOn);
    }

    // documents with an expiry date (fitness certificates and the like); only the latest of each title counts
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
      const sev = expirySeverity(d.expiresOn, today);
      if (sev) out.push({ kind: "document_expiry", severity: sev, date: d.expiresOn, personId: d.personId, name: fullName(p), text: d.expiresOn < today ? `A expirat: ${d.title}` : `Expiră: ${d.title}`, href: profile(d.personId, "documents") });
    }

    // scheduled addenda applying soon
    const changes = await tx
      .select({ ch: contractChange, personId: contract.personId, employeeNo: contract.employeeNo })
      .from(contractChange)
      .innerJoin(contract, eq(contract.id, contractChange.contractId))
      .where(and(eq(contractChange.status, "scheduled"), sql`${contractChange.effectiveDate} <= ${addDays(today, 30)}`));
    const byAddendum = new Map<string, { personId: string; date: string; fields: string[]; label: string }>();
    for (const { ch, personId, employeeNo } of changes) {
      if (!wanted(personId) || !activePeople.has(personId)) continue;
      const key = `${ch.contractId}|${ch.effectiveDate}`;
      const e = byAddendum.get(key) ?? { personId, date: ch.effectiveDate, fields: [], label: ch.addendumNo ? `AA${ch.addendumNo} la contractul cu marca ${employeeNo}` : `Modificare la contractul cu marca ${employeeNo}` };
      e.fields.push((FIELD_LABELS[ch.field] ?? ch.field).toLowerCase());
      byAddendum.set(key, e);
    }
    for (const a of byAddendum.values())
      out.push({ kind: "addendum", severity: a.date <= addDays(today, 7) ? "warning" : "info", date: a.date, personId: a.personId, name: fullName(activePeople.get(a.personId)!), text: `${a.label} se aplică (${[...new Set(a.fields)].join(", ")})`, href: profile(a.personId, "contract") });

    // generated documents waiting for the signed copy
    const unsigned = await tx
      .select({ id: generatedDocument.id, title: generatedDocument.title, createdAt: generatedDocument.createdAt, personId: generatedDocument.personId, lastName: person.lastName, firstName: person.firstName })
      .from(generatedDocument)
      .innerJoin(person, eq(person.id, generatedDocument.personId))
      .where(eq(generatedDocument.status, "awaiting_signature"));
    for (const g of unsigned) {
      if (!wanted(g.personId)) continue;
      const created = g.createdAt.toISOString().slice(0, 10);
      out.push({ kind: "awaiting_signature", severity: daysUntil(today, created) > 14 ? "warning" : "info", date: created, personId: g.personId, name: fullName(g), text: `Așteaptă copia semnată: ${g.title} (generat la ${formatRo(created)})`, href: `/app/documents/${g.id}` });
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
      if (left > 0 && b.carryoverExpiresOn && b.carryoverExpiresOn >= today && b.carryoverExpiresOn <= horizon)
        out.push({ kind: "carryover_expiry", severity: expirySeverity(b.carryoverExpiresOn, today) ?? "info", date: b.carryoverExpiresOn, personId: c.personId, name, text: `${left} ${left === 1 ? "zi reportată expiră" : "zile reportate expiră"} (marca ${c.employeeNo})`, href: profile(c.personId, "leave") });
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

  return sortAlerts(out);
}

/** HR only. */
export async function hrAlerts(actor: LeaveActor, today: IsoDate = todayIso()) {
  if (!actor.isHr) throw new AccessError();
  return companyAlerts(actor.companyId, today);
}

/**
 * The manager's team only, and only the kinds that concern running the team
 * (no identity documents, salaries or medical details). Links lead to pages
 * the manager can open.
 */
export async function managerAlerts(actor: LeaveActor, today: IsoDate = todayIso()) {
  const { members } = await teamMembers(actor, today);
  if (!members.length) return [];
  const ids = new Set(members.map((m) => m.personId));
  const all = await companyAlerts(actor.companyId, today, { personIds: ids });
  return all
    .filter((a) => MANAGER_ALERT_KINDS.includes(a.kind))
    .map((a) => ({
      ...a,
      // the manager does not see the employee file: generic wording, link to the team
      text: a.kind === "document_expiry" ? (a.date && a.date < today ? "A expirat un document din dosar (ex. fișa de aptitudine)" : "Expiră un document din dosar (ex. fișa de aptitudine)") : a.kind === "ack_pending" ? "Nu a confirmat toate documentele de luat la cunoștință" : a.text,
      href: "/app/team",
    }));
}
