import "server-only";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { withContext, type DbContext } from "@/db/context";
import { company, companyUserRole, user, workSchedule } from "@/db/schema";
import { diffFields, recordAudit, type AuditActor } from "@/lib/audit";
import { sendInvitation } from "@/lib/invitations";
import { isValidCui, normaliseCui } from "@/lib/validation/cui";

const text = (label: string) => z.string().trim().min(1, `${label} este obligatoriu.`).max(300);
const optionalText = z
  .string()
  .trim()
  .max(300)
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

export const companyInput = z.object({
  name: text("Denumirea"),
  registeredOffice: text("Sediul"),
  tradeRegisterNo: text("Nr. de înregistrare la Registrul Comerțului"),
  cui: z
    .string()
    .trim()
    .transform(normaliseCui)
    .refine(isValidCui, "CUI invalid (verificați cifrele și cifra de control)."),
  legalRepName: text("Numele reprezentantului legal"),
  legalRepTitle: text("Calitatea reprezentantului legal"),
  directorName: optionalText,
  competentCourt: optionalText,
});
export type CompanyInput = z.infer<typeof companyInput>;

const COMPANY_FIELDS = Object.keys(companyInput.shape);

export class DuplicateError extends Error {}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export async function listCompanies() {
  return withContext({ platformAdmin: true }, (tx) =>
    tx
      .select({
        id: company.id,
        name: company.name,
        cui: company.cui,
        isActive: company.isActive,
        createdAt: company.createdAt,
        hrCount: sql<number>`(select count(*)::int from company_user_role r where r.company_id = "company"."id" and r.role = 'hr')`,
      })
      .from(company)
      .orderBy(asc(company.name)),
  );
}

export async function getCompany(ctx: DbContext, id: string) {
  const [row] = await withContext(ctx, (tx) => tx.select().from(company).where(eq(company.id, id)));
  return row ?? null;
}

export async function createCompany(actor: AuditActor, input: CompanyInput): Promise<string> {
  try {
    return await withContext({ platformAdmin: true, userId: actor.userId }, async (tx) => {
      const [row] = await tx.insert(company).values(input).returning({ id: company.id });
      // A new company starts with the usual full-time schedule, so the first contracts and the timesheet
      // have a real schedule instead of an implicit one (audit 2026-12-08; de confirmat: 09:00–17:30).
      await tx.insert(workSchedule).values({
        companyId: row.id,
        name: "L–V 8 ore",
        kind: "fixed",
        hoursPerDay: 8,
        startTime: "09:00",
        endTime: "17:30",
        breakMinutes: 30,
        workDays: "luni până vineri",
        weekdays: [1, 2, 3, 4, 5],
        description: "Program standard, creat automat; îl puteți modifica.",
      });
      await recordAudit(tx, actor, {
        companyId: row.id,
        action: "company.created",
        entityType: "company",
        entityId: row.id,
        summary: `Firmă creată: ${input.name}`,
        changes: diffFields(null, input, COMPANY_FIELDS),
      });
      return row.id;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new DuplicateError("Există deja o firmă cu acest CUI.");
    throw err;
  }
}

export async function updateCompany(actor: AuditActor, ctx: DbContext, id: string, input: CompanyInput): Promise<void> {
  try {
    await withContext(ctx, async (tx) => {
      const [before] = await tx.select().from(company).where(eq(company.id, id)).for("update");
      if (!before) throw new Error("Company not found");
      const changes = diffFields(before, input, COMPANY_FIELDS);
      if (!Object.keys(changes).length) return;
      await tx.update(company).set({ ...input, updatedAt: new Date() }).where(eq(company.id, id));
      await recordAudit(tx, actor, {
        companyId: id,
        action: "company.updated",
        entityType: "company",
        entityId: id,
        summary: "Date firmă modificate",
        changes,
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new DuplicateError("Există deja o firmă cu acest CUI.");
    throw err;
  }
}

export async function setCompanyActive(actor: AuditActor, id: string, isActive: boolean): Promise<void> {
  await withContext({ platformAdmin: true }, async (tx) => {
    const [before] = await tx.select({ isActive: company.isActive }).from(company).where(eq(company.id, id));
    if (!before || before.isActive === isActive) return;
    await tx.update(company).set({ isActive, updatedAt: new Date() }).where(eq(company.id, id));
    await recordAudit(tx, actor, {
      companyId: id,
      action: isActive ? "company.activated" : "company.deactivated",
      entityType: "company",
      entityId: id,
      changes: { isActive: { old: before.isActive, new: isActive } },
    });
  });
}

export const inviteInput = z.object({
  name: z.string().trim().min(3, "Introduceți numele complet.").max(200),
  email: z.email("Adresă de email invalidă.").transform((v) => v.trim().toLowerCase()),
});

export type CompanyUserRow = {
  userId: string;
  name: string;
  email: string;
  status: "invited" | "active" | "blocked" | "deactivated";
  twoFactorEnabled: boolean | null;
  roles: string[];
};

/** Users with an explicit role in the company (HR, employees with accounts). */
export async function listCompanyUsers(ctx: DbContext, companyId: string): Promise<CompanyUserRow[]> {
  const rows = await withContext(ctx, (tx) =>
    tx
      .select({
        userId: user.id,
        name: user.name,
        email: user.email,
        status: user.status,
        twoFactorEnabled: user.twoFactorEnabled,
        role: companyUserRole.role,
      })
      .from(companyUserRole)
      .innerJoin(user, eq(user.id, companyUserRole.userId))
      .where(eq(companyUserRole.companyId, companyId))
      .orderBy(asc(user.name)),
  );
  const byUser = new Map<string, CompanyUserRow>();
  for (const r of rows) {
    const existing = byUser.get(r.userId);
    if (existing) existing.roles.push(r.role);
    else byUser.set(r.userId, { ...r, roles: [r.role] });
  }
  return [...byUser.values()];
}

/**
 * Gives a person the HR role in a company. Creates the account when the email is
 * new and sends the invitation link (48 h); an existing active account just
 * receives the role.
 */
export async function addCompanyHrUser(
  actor: AuditActor,
  ctx: DbContext,
  companyId: string,
  input: z.infer<typeof inviteInput>,
): Promise<{ userId: string; invitationUrl: string | null }> {
  const companyRow = await getCompany(ctx, companyId);
  if (!companyRow) throw new Error("Company not found");

  let [existing] = await db.select().from(user).where(eq(user.email, input.email));
  if (!existing) {
    [existing] = await db
      .insert(user)
      .values({ id: crypto.randomUUID(), name: input.name, email: input.email, status: "invited" })
      .returning();
  }
  if (existing.status === "blocked" || existing.status === "deactivated") {
    throw new DuplicateError("Contul cu acest email este blocat sau dezactivat. Reactivați-l din lista de utilizatori.");
  }

  await withContext(ctx, async (tx) => {
    const [{ n }] = await tx
      .select({ n: count() })
      .from(companyUserRole)
      .where(and(eq(companyUserRole.companyId, companyId), eq(companyUserRole.userId, existing.id), eq(companyUserRole.role, "hr")));
    if (n > 0) throw new DuplicateError("Această persoană are deja rolul HR în firmă.");
    await tx.insert(companyUserRole).values({ companyId, userId: existing.id, role: "hr" });
    await recordAudit(tx, actor, {
      companyId,
      action: "user.role_granted",
      entityType: "user",
      entityId: existing.id,
      summary: `Rol HR acordat: ${existing.name} (${existing.email})`,
      changes: { role: { old: null, new: "hr" } },
    });
  });

  const invitationUrl =
    existing.status === "invited"
      ? await sendInvitation({ userId: existing.id, invitedBy: actor.userId, companyName: companyRow.name, roleLabel: "HR" })
      : null;
  return { userId: existing.id, invitationUrl };
}

export async function removeCompanyRole(actor: AuditActor, ctx: DbContext, companyId: string, userId: string, role: "hr" | "employee") {
  await withContext(ctx, async (tx) => {
    const deleted = await tx
      .delete(companyUserRole)
      .where(and(eq(companyUserRole.companyId, companyId), eq(companyUserRole.userId, userId), eq(companyUserRole.role, role)))
      .returning();
    if (!deleted.length) return;
    await recordAudit(tx, actor, {
      companyId,
      action: "user.role_revoked",
      entityType: "user",
      entityId: userId,
      changes: { role: { old: role, new: null } },
    });
  });
}
