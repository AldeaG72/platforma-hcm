import "server-only";
import { and, eq, inArray, isNull, lte, ne } from "drizzle-orm";
import type { Tx } from "@/db/context";
import { companyUserRole, contract, person, suspension, termination } from "@/db/schema";
import { suspendedOn } from "@/lib/employment-events";

/**
 * Brings contract statuses in line with dated suspensions and terminations
 * (SPEC §6.5: "starea contractului se actualizează automat"). Runs inside the
 * caller's company transaction, lazily, whenever personnel screens load.
 */
export async function applyDueEvents(tx: Tx, today: string) {
  // Terminations whose date has come.
  const due = await tx.select().from(termination).where(and(isNull(termination.appliedAt), lte(termination.terminationDate, today)));
  for (const t of due) {
    await tx.update(contract).set({ status: "terminated", updatedAt: new Date() }).where(eq(contract.id, t.contractId));
    await tx.update(termination).set({ appliedAt: new Date() }).where(eq(termination.id, t.id));
    await deactivateAccountIfNoContract(tx, t.contractId);
  }

  // Suspensions: a contract is "suspended" exactly while a suspension covers today.
  const live = await tx.select({ id: contract.id, status: contract.status }).from(contract).where(ne(contract.status, "terminated"));
  if (!live.length) return;
  const susp = await tx
    .select()
    .from(suspension)
    .where(inArray(suspension.contractId, live.map((c) => c.id)));
  for (const c of live) {
    const covered = susp.some((s) => s.contractId === c.id && suspendedOn(s, today));
    const wanted = covered ? "suspended" : "active";
    if (c.status !== wanted) await tx.update(contract).set({ status: wanted, updatedAt: new Date() }).where(eq(contract.id, c.id));
  }
}

/** The employee account loses access once the person has no contract left (SPEC §6.5). */
export async function deactivateAccountIfNoContract(tx: Tx, contractId: string) {
  const [c] = await tx.select({ personId: contract.personId, companyId: contract.companyId }).from(contract).where(eq(contract.id, contractId));
  if (!c) return;
  const others = await tx
    .select({ id: contract.id })
    .from(contract)
    .where(and(eq(contract.personId, c.personId), ne(contract.status, "terminated")));
  if (others.length) return;
  const [p] = await tx.select({ userId: person.userId }).from(person).where(eq(person.id, c.personId));
  if (!p?.userId) return;
  await tx
    .delete(companyUserRole)
    .where(and(eq(companyUserRole.companyId, c.companyId), eq(companyUserRole.userId, p.userId), eq(companyUserRole.role, "employee")));
}
