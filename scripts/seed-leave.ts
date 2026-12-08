// Fictitious leave data for the development database (SPEC §15.3, stage 4):
// employee and manager accounts, leave of every kind, requests waiting at each
// step, a negative balance, an expiring carry-over and a missing medical original.
import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../src/db/schema";
import { addDays } from "../src/lib/dates";
import { countLeaveDays, DEFAULT_LEAVE_TYPES } from "../src/lib/leave";
import { holidayChecker, isWorkingDay, nthWorkingDay } from "../src/lib/working-days";

type Db = NodePgDatabase<typeof s>;
type MkUser = (name: string, email: string, opts?: { status?: "active" | "invited" }) => Promise<string>;

/** Accounts created here (all with the development password, except the invited one). */
export const LEAVE_ACCOUNTS = [
  { key: "alina", name: "Alina Dobre", email: "alina.dobre@alfa.test", note: "manager (Echipa mea) și angajat" },
  { key: "b2b2", name: "Ioana Neagu", email: "ioana.neagu@alfa.test", note: "angajat" },
  { key: "b2b3", name: "Cosmin Barbu", email: "cosmin.barbu@alfa.test", note: "angajat cu sold negativ" },
] as const;

export async function seedLeave(db: Db, companyId: string, opts: { actorName: string; actorUserId: string | null; mkUser: MkUser; today: string }) {
  const { today } = opts;
  const isHoliday = holidayChecker();
  const year = Number(today.slice(0, 4));

  const types = await db
    .insert(s.leaveType)
    .values(DEFAULT_LEAVE_TYPES.map((t, i) => ({ companyId, key: t.key, code: t.code, name: t.name, kind: t.kind, eventDays: t.eventDays ?? null, unit: t.unit, documentRequired: t.documentRequired, documentLabel: t.documentLabel ?? null, paid: t.paid, templateCode: t.templateCode ?? null, sortOrder: (i + 1) * 10 })))
    .returning();
  await db.insert(s.leaveSetting).values({ companyId });
  const type = (key: string) => types.find((t) => t.key === key)!;

  const people = await db.select().from(s.person).where(eq(s.person.companyId, companyId));
  const contracts = await db.select().from(s.contract).where(eq(s.contract.companyId, companyId));
  const who = (last: string, first: string) => {
    const p = people.find((x) => x.lastName === last && x.firstName === first)!;
    const c = contracts.filter((x) => x.personId === p.id).sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
    return { p, c };
  };
  const ppl = {
    alina: who("Dobre", "Alina"),
    b2b1: who("Iordache", "Florin"),
    b2b2: who("Neagu", "Ioana"),
    b2b3: who("Barbu", "Cosmin"),
    b2b4: who("Lungu", "Adriana"),
    r1: who("Ene", "Larisa"),
    d1: who("Olteanu", "Marian"),
    c1: who("Voicu", "Andreea"),
    t1: who("Ciobanu", "Ionuț"),
  };

  // Accounts linked to person records.
  for (const a of LEAVE_ACCOUNTS) {
    const userId = await opts.mkUser(a.name, a.email);
    await db.insert(s.companyUserRole).values({ companyId, userId, role: "employee" });
    await db.update(s.person).set({ userId, workEmail: a.email }).where(eq(s.person.id, ppl[a.key].p.id));
  }
  const invited = await opts.mkUser("Florin Iordache", "florin.iordache@alfa.test", { status: "invited" });
  await db.insert(s.companyUserRole).values({ companyId, userId: invited, role: "employee" });
  await db.update(s.person).set({ userId: invited }).where(eq(s.person.id, ppl.b2b1.p.id));

  /** A range of `n` working days starting at the first working day on/after today + offset, kept inside one year. */
  const span = (offset: number, n: number) => {
    let start = addDays(today, offset);
    while (!isWorkingDay(start, isHoliday)) start = addDays(start, 1);
    let end = nthWorkingDay(start, n, isHoliday);
    if (end.slice(0, 4) !== start.slice(0, 4)) {
      start = offset < 0 ? addDays(`${start.slice(0, 4)}-12-31`, -14) : `${end.slice(0, 4)}-01-05`;
      while (!isWorkingDay(start, isHoliday)) start = addDays(start, 1);
      end = nthWorkingDay(start, n, isHoliday);
    }
    return { start, end };
  };
  const calendar = (offset: number, n: number) => ({ start: addDays(today, offset), end: addDays(today, offset + n - 1) });

  type Step = "submitted" | "manager_approved" | "hr_approved" | "submitted_by_hr" | "cancel_requested";
  const add = async (
    key: keyof typeof ppl,
    typeKey: string,
    range: { start: string; end: string },
    status: (typeof s.leaveRequest.$inferInsert)["status"],
    steps: Step[],
    extra: Partial<typeof s.leaveRequest.$inferInsert> = {},
  ) => {
    const { p, c } = ppl[key];
    const t = type(typeKey);
    // Realistic history: asked two weeks before the leave, one step a day, never in the future.
    const asked = Math.min(Date.now() - 3_600_000, Date.parse(`${range.start}T09:00:00Z`) - 14 * 86_400_000);
    const when = (step: number) => new Date(Math.min(Date.now() - 60_000 * (10 - step), asked + step * 86_400_000));
    const [row] = await db
      .insert(s.leaveRequest)
      .values({
        companyId,
        contractId: c.id,
        personId: p.id,
        leaveTypeId: t.id,
        startDate: range.start,
        endDate: range.end,
        days: countLeaveDays(range.start, range.end, t.unit, isHoliday),
        status,
        createdByName: steps[0] === "submitted_by_hr" ? opts.actorName : `${p.firstName} ${p.lastName}`,
        createdAt: when(0),
        ...extra,
      })
      .returning();
    const manager = c.managerPersonId ? people.find((x) => x.id === c.managerPersonId) : null;
    for (const [i, action] of steps.entries()) {
      const actorName = action === "submitted" || action === "cancel_requested" ? `${p.firstName} ${p.lastName}` : action === "manager_approved" ? (manager ? `${manager.firstName} ${manager.lastName}` : opts.actorName) : opts.actorName;
      await db.insert(s.leaveRequestEvent).values({ companyId, requestId: row.id, action, actorName, reason: action === "cancel_requested" ? "Planurile s-au schimbat" : null, createdAt: when(i) });
    }
    return row;
  };
  const approved: Step[] = ["submitted", "manager_approved", "hr_approved"];

  // Ioana Neagu: two leaves taken, one waiting for her manager, a medical leave without the original.
  await add("b2b2", "co", { start: `${year}-04-13`, end: `${year}-04-17` }, "approved", approved);
  await add("b2b2", "co", { start: `${year}-08-03`, end: `${year}-08-14` }, "approved", approved);
  await add("b2b2", "co", span(14, 3), "pending_manager", ["submitted"], { note: "Concediu de sărbători" });
  const lastMonthEnd = addDays(`${today.slice(0, 8)}01`, -1);
  await add("b2b2", "cm", { start: addDays(lastMonthEnd, -9), end: addDays(lastMonthEnd, -5) }, "approved", approved, { sickSeries: "CCMAM", sickNumber: "4402117", sickCode: "01" });

  // Cosmin Barbu (hired a month ago): leave in advance → negative balance.
  await add("b2b3", "co", span(7, 5), "approved", approved);

  // Florin Iordache: an approved leave with a cancellation waiting for the manager.
  await add("b2b1", "co", span(21, 2), "approved", [...approved, "cancel_requested"], { cancelFrom: span(21, 2).start, cancelStatus: "pending_manager", cancelReason: "Planurile s-au schimbat" });
  await add("b2b1", "co", { start: `${year}-07-06`, end: `${year}-07-17` }, "approved", approved);

  // Adriana Lungu: 4 days carried over, valid only until soon.
  await db.insert(s.leaveEntitlement).values({ companyId, contractId: ppl.b2b4.c.id, year, carryoverDays: 4, carryoverExpiresOn: addDays(today, 20), note: "Reportat la preluarea datelor", updatedByName: opts.actorName });
  await add("b2b4", "co", { start: `${year}-05-18`, end: `${year}-05-22` }, "approved", approved);

  // Alina Dobre (manager): her own request goes to her manager.
  await add("alina", "co", span(10, 2), "pending_manager", ["submitted"]);
  await add("alina", "co", { start: `${year}-06-15`, end: `${year}-06-26` }, "approved", approved);

  // Others: waiting at HR, a medical leave at HR, a family event, an unpaid leave entered by HR.
  await add("r1", "co", span(9, 4), "pending_hr", ["submitted", "manager_approved"]);
  await add("d1", "cm", calendar(-6, 7), "pending_hr", ["submitted", "manager_approved"], { sickSeries: "CCMAM", sickNumber: "4402398", sickCode: "01" });
  await add("c1", "death_1", span(-40, 3), "approved", ["submitted_by_hr"], { eventRelation: "Tată", eventDate: addDays(today, -42) });
  await add("t1", "cfp", span(-60, 2), "approved", ["submitted_by_hr"], { note: "Motive personale" });
  await add("t1", "blood", span(-20, 1), "approved", ["submitted_by_hr"]);

  // A data-correction request and the company visibility rule (managers see the birth date).
  await db.insert(s.correctionRequest).values({ companyId, personId: ppl.b2b2.p.id, message: "Mi-am schimbat numărul de telefon personal: 0700 000 111 (număr fictiv)." });
  await db.insert(s.managerVisibility).values({ companyId, managerPersonId: null, fields: { birthDate: true }, updatedByName: opts.actorName });

  const pending = await db.select().from(s.leaveRequest).where(and(eq(s.leaveRequest.companyId, companyId), eq(s.leaveRequest.status, "pending_manager")));
  return { requests: (await db.select({ id: s.leaveRequest.id }).from(s.leaveRequest).where(eq(s.leaveRequest.companyId, companyId))).length, pending: pending.length };
}
