import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { withContext } from "@/db/context";
import { company, companyUserRole, session, user } from "@/db/schema";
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
};

export async function listAllUsers(): Promise<AdminUserRow[]> {
  const users = await db.select().from(user).orderBy(asc(user.name));
  const roles = await withContext({ platformAdmin: true }, (tx) =>
    tx
      .select({ userId: companyUserRole.userId, companyId: company.id, companyName: company.name, role: companyUserRole.role })
      .from(companyUserRole)
      .innerJoin(company, eq(company.id, companyUserRole.companyId)),
  );
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    status: u.status,
    isPlatformAdmin: u.isPlatformAdmin,
    twoFactorEnabled: Boolean(u.twoFactorEnabled),
    companies: roles.filter((r) => r.userId === u.id).map(({ companyId, companyName, role }) => ({ companyId, companyName, role })),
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
