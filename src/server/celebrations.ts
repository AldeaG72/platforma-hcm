import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { withContext } from "@/db/context";
import { contract, person } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { upcomingCelebrations as upcoming, type CelebrationInput } from "@/lib/celebrations";
import type { IsoDate } from "@/lib/dates";
import { AccessError, type LeaveActor } from "./leave";
import { todayIso } from "./personnel";

/**
 * Birthdays and work anniversaries of the company's active people who agreed
 * to show them (SPEC §8: data minimisation). Only day and month of a birthday,
 * never the year or the age. Any member of the company (or HR) may read it.
 */
export async function companyCelebrations(actor: LeaveActor, today: IsoDate = todayIso(), days = 30) {
  if (!actor.personId && !actor.isHr) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const rows = await tx
      .select({ personId: person.id, lastName: person.lastName, firstName: person.firstName, birthDate: person.birthDate, start: contract.startDate })
      .from(contract)
      .innerJoin(person, eq(person.id, contract.personId))
      .where(and(ne(contract.status, "terminated"), eq(person.celebrationsConsent, true)));
    const byPerson = new Map<string, CelebrationInput>();
    for (const r of rows) {
      const p = byPerson.get(r.personId);
      if (!p) byPerson.set(r.personId, { personId: r.personId, name: `${r.firstName} ${r.lastName}`, birthDate: r.birthDate, firstStart: r.start });
      else if (r.start < (p.firstStart ?? r.start)) p.firstStart = r.start;
    }
    return upcoming([...byPerson.values()], today, days);
  });
}

/** The person's own choice (logged). */
export async function myCelebrationsConsent(actor: LeaveActor) {
  if (!actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [row] = await tx.select({ v: person.celebrationsConsent }).from(person).where(eq(person.id, actor.personId!));
    return row?.v ?? false;
  });
}

export async function setCelebrationsConsent(actor: LeaveActor, value: boolean) {
  if (!actor.personId) throw new AccessError();
  await withContext({ companyId: actor.companyId }, async (tx) => {
    await tx.update(person).set({ celebrationsConsent: value }).where(eq(person.id, actor.personId!));
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: value ? "person.celebrations_consent_given" : "person.celebrations_consent_withdrawn",
      entityType: "person",
      entityId: actor.personId!,
      summary: value ? "Acord pentru afișarea zilei de naștere și a aniversării în firmă" : "Acord retras pentru afișarea zilei de naștere și a aniversării în firmă",
    });
  });
}
