import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { withContext } from "@/db/context";
import { company, payrollProvider, payrollProviderClient, payrollProviderUser, user } from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { sendInvitation } from "@/lib/invitations";
import { isValidCui, normaliseCui } from "@/lib/validation/cui";
import { errorsOf, type Result } from "./personnel";

// Payroll providers (SPEC §2, §2.4): an external payroll firm with its own users,
// serving one or more client companies. Managed by the platform administrator.

const admin = { platformAdmin: true } as const;

export async function listProviders() {
  return withContext(admin, async (tx) => {
    const providers = await tx.select().from(payrollProvider).orderBy(asc(payrollProvider.name));
    const users = await tx
      .select({ providerId: payrollProviderUser.providerId, userId: user.id, name: user.name, email: user.email, status: user.status })
      .from(payrollProviderUser)
      .innerJoin(user, eq(user.id, payrollProviderUser.userId))
      .orderBy(asc(user.name));
    const clients = await tx
      .select({ providerId: payrollProviderClient.providerId, companyId: company.id, name: company.name })
      .from(payrollProviderClient)
      .innerJoin(company, eq(company.id, payrollProviderClient.companyId))
      .orderBy(asc(company.name));
    return providers.map((p) => ({ ...p, users: users.filter((u) => u.providerId === p.id), clients: clients.filter((c) => c.providerId === p.id) }));
  });
}

const providerInput = z.object({
  name: z.string().trim().min(2, "Completați denumirea.").max(200),
  cui: z
    .string()
    .trim()
    .transform((v) => (v ? normaliseCui(v) : ""))
    .refine((v) => !v || isValidCui(v), "CUI invalid."),
});

export async function createProvider(actor: AuditActor, raw: Record<string, unknown>): Promise<Result<{ id: string }>> {
  const parsed = providerInput.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error) };
  return withContext(admin, async (tx) => {
    const [dup] = await tx.select({ id: payrollProvider.id }).from(payrollProvider).where(eq(payrollProvider.name, parsed.data.name));
    if (dup) return { ok: false, fieldErrors: { name: ["Există deja un furnizor cu această denumire."] } };
    const [row] = await tx.insert(payrollProvider).values({ name: parsed.data.name, cui: parsed.data.cui || null }).returning({ id: payrollProvider.id });
    await recordAudit(tx, actor, { companyId: null, action: "payroll_provider.created", entityType: "payroll_provider", entityId: row.id, summary: `Furnizor payroll creat: ${parsed.data.name}` });
    return { ok: true, id: row.id };
  });
}

const userInput = z.object({
  name: z.string().trim().min(2, "Completați numele.").max(200),
  email: z.string().trim().toLowerCase().pipe(z.email("Email invalid.")),
});

/** Adds a user to a provider (account created and invited when the email is new). */
export async function addProviderUser(actor: AuditActor, providerId: string, raw: Record<string, unknown>): Promise<Result<{ invitationUrl: string | null }>> {
  const parsed = userInput.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error) };
  const [provider] = await withContext(admin, (tx) => tx.select().from(payrollProvider).where(eq(payrollProvider.id, providerId)));
  if (!provider) return { ok: false, fieldErrors: {}, message: "Furnizorul nu există." };
  let [existing] = await db.select().from(user).where(eq(user.email, parsed.data.email));
  if (!existing) [existing] = await db.insert(user).values({ id: crypto.randomUUID(), name: parsed.data.name, email: parsed.data.email, status: "invited" }).returning();
  if (existing.status === "blocked" || existing.status === "deactivated") return { ok: false, fieldErrors: { email: ["Contul cu acest email este blocat sau dezactivat."] } };
  const added = await withContext(admin, async (tx) => {
    const [dup] = await tx.select({ id: payrollProviderUser.id }).from(payrollProviderUser).where(and(eq(payrollProviderUser.providerId, providerId), eq(payrollProviderUser.userId, existing.id)));
    if (dup) return false;
    await tx.insert(payrollProviderUser).values({ providerId, userId: existing.id });
    await recordAudit(tx, actor, { companyId: null, action: "payroll_provider.user_added", entityType: "payroll_provider", entityId: providerId, summary: `${existing.name} (${existing.email}) adăugat la ${provider.name}` });
    return true;
  });
  if (!added) return { ok: false, fieldErrors: { email: ["Persoana face deja parte din acest furnizor."] } };
  const invitationUrl = existing.status === "invited" ? await sendInvitation({ userId: existing.id, invitedBy: actor.userId, companyName: provider.name, roleLabel: "Furnizor payroll" }) : null;
  return { ok: true, invitationUrl };
}

export async function removeProviderUser(actor: AuditActor, providerId: string, userId: string) {
  await withContext(admin, async (tx) => {
    const del = await tx.delete(payrollProviderUser).where(and(eq(payrollProviderUser.providerId, providerId), eq(payrollProviderUser.userId, userId))).returning();
    if (del.length) await recordAudit(tx, actor, { companyId: null, action: "payroll_provider.user_removed", entityType: "payroll_provider", entityId: providerId, summary: `Utilizator scos de la furnizor (${userId})` });
  });
}

/** Sets (or clears) the payroll provider of a company. */
export async function setCompanyProvider(actor: AuditActor, companyId: string, providerId: string | null) {
  await withContext(admin, async (tx) => {
    const [before] = await tx.select().from(payrollProviderClient).where(eq(payrollProviderClient.companyId, companyId));
    if ((before?.providerId ?? null) === providerId) return;
    await tx.delete(payrollProviderClient).where(eq(payrollProviderClient.companyId, companyId));
    let name: string | null = null;
    if (providerId) {
      const [p] = await tx.select().from(payrollProvider).where(eq(payrollProvider.id, providerId));
      if (!p) throw new Error("Provider not found");
      name = p.name;
      await tx.insert(payrollProviderClient).values({ companyId, providerId });
    }
    await recordAudit(tx, actor, {
      companyId,
      action: "payroll_provider.client_set",
      entityType: "company",
      entityId: companyId,
      summary: name ? `Furnizor payroll: ${name}` : "Furnizorul payroll a fost scos",
      changes: { providerId: { old: before?.providerId ?? null, new: providerId } },
    });
  });
}

/** The provider a user works for (one per user), or null. */
export async function providerOfUser(userId: string): Promise<{ id: string; name: string } | null> {
  return withContext({ userId }, async (tx) => {
    const [row] = await tx
      .select({ id: payrollProvider.id, name: payrollProvider.name })
      .from(payrollProviderUser)
      .innerJoin(payrollProvider, eq(payrollProvider.id, payrollProviderUser.providerId))
      .where(and(eq(payrollProviderUser.userId, userId), eq(payrollProvider.isActive, true)))
      .limit(1);
    return row ?? null;
  });
}

/** Active client companies of the user's provider. */
export async function providerClients(userId: string, providerId: string) {
  return withContext({ userId }, (tx) =>
    tx
      .select({ id: company.id, name: company.name, cui: company.cui })
      .from(payrollProviderClient)
      .innerJoin(company, eq(company.id, payrollProviderClient.companyId))
      .where(and(eq(payrollProviderClient.providerId, providerId), eq(company.isActive, true)))
      .orderBy(asc(company.name)),
  );
}

/** Whether the user's provider serves this company (checked on every provider request). */
export async function providerServes(userId: string, providerId: string, companyId: string): Promise<boolean> {
  const list = await providerClients(userId, providerId);
  return list.some((c) => c.id === companyId);
}

/** The provider of a company, for HR screens. */
export async function companyProvider(companyId: string) {
  return withContext({ companyId }, async (tx) => {
    const [row] = await tx
      .select({ id: payrollProvider.id, name: payrollProvider.name })
      .from(payrollProviderClient)
      .innerJoin(payrollProvider, eq(payrollProvider.id, payrollProviderClient.providerId))
      .where(eq(payrollProviderClient.companyId, companyId));
    return row ?? null;
  });
}

/** Admin: provider of each company, for the companies list. */
export async function providersByCompany(companyIds: string[]) {
  if (!companyIds.length) return new Map<string, string>();
  const rows = await withContext(admin, (tx) =>
    tx.select({ companyId: payrollProviderClient.companyId, providerId: payrollProviderClient.providerId }).from(payrollProviderClient).where(inArray(payrollProviderClient.companyId, companyIds)),
  );
  return new Map(rows.map((r) => [r.companyId, r.providerId]));
}
