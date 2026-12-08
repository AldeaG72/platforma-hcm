import "server-only";
import { and, asc, eq, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { withContext } from "@/db/context";
import { company, companyUserRole, contract, payrollProvider, payrollProviderUser, person, session, user } from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { sendInvitation } from "@/lib/invitations";

export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  status: "invited" | "active" | "blocked" | "deactivated";
  isPlatformAdmin: boolean;
  twoFactorEnabled: boolean;
  companies: { companyId: string; companyName: string; role: string }[];
  /** Payroll providers the account works for (SPEC §6.13). */
  providers: { providerId: string; providerName: string }[];
};

export async function listAllUsers(): Promise<AdminUserRow[]> {
  const users = await db.select().from(user).orderBy(asc(user.name));
  const roles: { userId: string; companyId: string; companyName: string; role: string }[] = await withContext({ platformAdmin: true }, (tx) =>
    tx
      .select({ userId: companyUserRole.userId, companyId: company.id, companyName: company.name, role: companyUserRole.role })
      .from(companyUserRole)
      .innerJoin(company, eq(company.id, companyUserRole.companyId)),
  );
  // "Manager" is not a stored role: it follows from someone reporting to the person on an active contract.
  const managers = await withContext({ platformAdmin: true }, (tx) =>
    tx
      .selectDistinct({ userId: person.userId, companyId: company.id, companyName: company.name })
      .from(contract)
      .innerJoin(person, eq(person.id, contract.managerPersonId))
      .innerJoin(company, eq(company.id, person.companyId))
      .where(and(ne(contract.status, "terminated"))),
  );
  const providers = await withContext({ platformAdmin: true }, (tx) =>
    tx
      .select({ userId: payrollProviderUser.userId, providerId: payrollProvider.id, providerName: payrollProvider.name })
      .from(payrollProviderUser)
      .innerJoin(payrollProvider, eq(payrollProvider.id, payrollProviderUser.providerId)),
  );
  for (const m of managers) if (m.userId) roles.push({ userId: m.userId, companyId: m.companyId, companyName: m.companyName, role: "manager" });
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    status: u.status,
    isPlatformAdmin: u.isPlatformAdmin,
    twoFactorEnabled: Boolean(u.twoFactorEnabled),
    companies: roles.filter((r) => r.userId === u.id).map(({ companyId, companyName, role }) => ({ companyId, companyName, role })),
    providers: providers.filter((p) => p.userId === u.id).map(({ providerId, providerName }) => ({ providerId, providerName })),
  }));
}

/** Blocks or re-activates an account. Blocking also ends all its open sessions. */
export async function setUserBlocked(actor: AuditActor, userId: string, blocked: boolean): Promise<void> {
  if (userId === actor.userId) throw new Error("Nu vă puteți bloca propriul cont.");
  const [u] = await db.select().from(user).where(eq(user.id, userId));
  if (!u) throw new Error("User not found");
  if (blocked && u.status === "blocked") return;
  if (!blocked && u.status !== "blocked") return;
  // An account that never set a password goes back to "invited", otherwise to "active".
  const newStatus = blocked ? "blocked" : u.emailVerified ? "active" : "invited";
  await db.update(user).set({ status: newStatus, updatedAt: new Date() }).where(eq(user.id, userId));
  if (blocked) await db.delete(session).where(eq(session.userId, userId));
  await withContext({ platformAdmin: true }, (tx) =>
    recordAudit(tx, actor, {
      companyId: null,
      action: blocked ? "user.blocked" : "user.unblocked",
      entityType: "user",
      entityId: userId,
      summary: `${u.name} (${u.email})`,
      changes: { status: { old: u.status, new: newStatus } },
    }),
  );
}

export async function resendInvitation(actor: AuditActor, userId: string, companyName?: string | null): Promise<string> {
  const [u] = await db.select().from(user).where(eq(user.id, userId));
  if (!u || u.status !== "invited") throw new Error("Invitația se poate retrimite doar conturilor neactivate.");
  const url = await sendInvitation({ userId, invitedBy: actor.userId, companyName });
  await withContext({ platformAdmin: true }, (tx) =>
    recordAudit(tx, actor, {
      companyId: null,
      action: "user.invitation_sent",
      entityType: "user",
      entityId: userId,
      summary: `${u.name} (${u.email})`,
    }),
  );
  return url;
}
