import "server-only";
import { hashPassword } from "better-auth/crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { account, invitation, user } from "@/db/schema";
import { APP_NAME } from "./auth";
import { actionEmail, sendEmail } from "./email";
import { checkPassword } from "./password-policy";
import { hashToken, newToken } from "./tokens";

export const INVITATION_HOURS = 48;

/**
 * Issues a new invitation link for an account (any earlier unused link is revoked)
 * and emails it. Returns the link, e.g. for display in development.
 */
export async function sendInvitation(opts: {
  userId: string;
  invitedBy: string;
  companyName?: string | null;
  roleLabel?: string | null;
}): Promise<string> {
  const [u] = await db.select().from(user).where(eq(user.id, opts.userId));
  if (!u) throw new Error("User not found");
  const token = newToken();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(invitation)
      .set({ revokedAt: now })
      .where(and(eq(invitation.userId, u.id), isNull(invitation.usedAt), isNull(invitation.revokedAt)));
    await tx.insert(invitation).values({
      userId: u.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + INVITATION_HOURS * 3_600_000),
      createdBy: opts.invitedBy,
    });
  });
  const url = `${process.env.BETTER_AUTH_URL ?? "http://localhost:3000"}/invite/${token}`;
  const where = opts.companyName ? ` pentru ${opts.companyName}` : "";
  const role = opts.roleLabel ? ` cu rolul „${opts.roleLabel}”` : "";
  const { html, text } = actionEmail({
    greeting: `Bună ziua, ${u.name},`,
    lines: [
      `Ați fost invitat(ă) în ${APP_NAME}${where}${role}.`,
      `Apăsați butonul de mai jos pentru a vă seta parola. Linkul este valabil ${INVITATION_HOURS} de ore.`,
    ],
    actionLabel: "Activează contul",
    url,
    footer: "Dacă nu așteptați această invitație, ignorați mesajul.",
  });
  await sendEmail({ to: u.email, subject: `Invitație – ${APP_NAME}`, html, text });
  return url;
}

export type InvitationLookup =
  | { ok: true; invitationId: string; user: { id: string; name: string; email: string } }
  | { ok: false; reason: "not_found" | "expired" | "used" };

export async function findInvitation(token: string, now = new Date()): Promise<InvitationLookup> {
  const [row] = await db
    .select({ inv: invitation, u: { id: user.id, name: user.name, email: user.email, status: user.status } })
    .from(invitation)
    .innerJoin(user, eq(user.id, invitation.userId))
    .where(eq(invitation.tokenHash, hashToken(token)));
  if (!row || row.inv.revokedAt) return { ok: false, reason: "not_found" };
  if (row.inv.usedAt) return { ok: false, reason: "used" };
  if (row.inv.expiresAt <= now) return { ok: false, reason: "expired" };
  if (row.u.status === "blocked" || row.u.status === "deactivated") return { ok: false, reason: "not_found" };
  return { ok: true, invitationId: row.inv.id, user: { id: row.u.id, name: row.u.name, email: row.u.email } };
}

/** Sets the password chosen through an invitation link and activates the account. */
export async function acceptInvitation(
  token: string,
  password: string,
): Promise<{ ok: true; email: string } | { ok: false; errors: string[] }> {
  const found = await findInvitation(token);
  if (!found.ok) {
    const msg = {
      not_found: "Linkul de invitație nu este valid.",
      expired: "Linkul de invitație a expirat. Cereți o invitație nouă.",
      used: "Linkul de invitație a fost deja folosit.",
    }[found.reason];
    return { ok: false, errors: [msg] };
  }
  const problems = checkPassword(password, found.user.email);
  if (problems.length) return { ok: false, errors: problems };

  const hash = await hashPassword(password);
  const now = new Date();
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, found.user.id), eq(account.providerId, "credential")));
    if (existing) {
      await tx.update(account).set({ password: hash, updatedAt: now }).where(eq(account.id, existing.id));
    } else {
      await tx.insert(account).values({
        id: crypto.randomUUID(),
        accountId: found.user.id,
        providerId: "credential",
        userId: found.user.id,
        password: hash,
      });
    }
    await tx.update(user).set({ status: "active", emailVerified: true, updatedAt: now }).where(eq(user.id, found.user.id));
    await tx.update(invitation).set({ usedAt: now }).where(eq(invitation.id, found.invitationId));
  });
  return { ok: true, email: found.user.email };
}
