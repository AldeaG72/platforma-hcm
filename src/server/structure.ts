import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { withContext } from "@/db/context";
import { costCenter, department, team, workPoint } from "@/db/schema";
import { diffFields, recordAudit, type AuditActor } from "@/lib/audit";

// The company's organisational lists (SPEC §5.1): work points, departments,
// teams and cost centres. Items are never deleted (later stages reference them);
// they are deactivated instead.

export type StructureKind = "work_point" | "department" | "team" | "cost_center";

const name = z.string().trim().min(1, "Denumirea este obligatorie.").max(200);

export const structureInputs = {
  work_point: z.object({ name, address: z.string().trim().min(1, "Adresa este obligatorie.").max(300) }),
  department: z.object({ name }),
  team: z.object({ name, departmentId: z.uuid("Alegeți departamentul.") }),
  cost_center: z.object({ code: z.string().trim().min(1, "Codul este obligatoriu.").max(50), name }),
} as const;

const TABLES = { work_point: workPoint, department, team, cost_center: costCenter } as const;

export class StructureError extends Error {}

function isUniqueViolation(err: unknown) {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

const DUPLICATE: Record<StructureKind, string> = {
  work_point: "Există deja un punct de lucru cu această denumire.",
  department: "Există deja un departament cu această denumire.",
  team: "Există deja o echipă cu această denumire în departament.",
  cost_center: "Există deja un centru de cost cu acest cod.",
};

export async function listStructure(companyId: string) {
  return withContext({ companyId }, async (tx) => ({
    workPoints: await tx.select().from(workPoint).orderBy(asc(workPoint.name)),
    departments: await tx.select().from(department).orderBy(asc(department.name)),
    teams: await tx.select().from(team).orderBy(asc(team.name)),
    costCenters: await tx.select().from(costCenter).orderBy(asc(costCenter.code)),
  }));
}

export async function createStructureItem(
  actor: AuditActor,
  companyId: string,
  kind: StructureKind,
  raw: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; fieldErrors: Record<string, string[]> }> {
  const parsed = structureInputs[kind].safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  const data = parsed.data as Record<string, string>;
  try {
    await withContext({ companyId }, async (tx) => {
      if (kind === "team") {
        const [d] = await tx.select({ id: department.id }).from(department).where(eq(department.id, data.departmentId));
        if (!d) throw new StructureError("Departamentul nu există.");
      }
      const table = TABLES[kind];
      const [row] = await tx
        .insert(table)
        .values({ ...data, companyId } as never)
        .returning({ id: table.id });
      await recordAudit(tx, actor, {
        companyId,
        action: `${kind}.created`,
        entityType: kind,
        entityId: row.id,
        summary: data.name,
        changes: diffFields(null, data),
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, fieldErrors: { [kind === "cost_center" ? "code" : "name"]: [DUPLICATE[kind]] } };
    if (err instanceof StructureError) return { ok: false, fieldErrors: { departmentId: [err.message] } };
    throw err;
  }
  return { ok: true };
}

export async function updateStructureItem(
  actor: AuditActor,
  companyId: string,
  kind: StructureKind,
  id: string,
  raw: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; fieldErrors: Record<string, string[]> }> {
  const parsed = structureInputs[kind].safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  const data = parsed.data as Record<string, string>;
  const table = TABLES[kind];
  try {
    await withContext({ companyId }, async (tx) => {
      const [before] = await tx.select().from(table).where(eq(table.id, id));
      if (!before) throw new StructureError("Elementul nu există.");
      const changes = diffFields(before as Record<string, unknown>, data, Object.keys(data));
      if (!Object.keys(changes).length) return;
      await tx.update(table).set(data as never).where(and(eq(table.id, id), eq(table.companyId, companyId)));
      await recordAudit(tx, actor, { companyId, action: `${kind}.updated`, entityType: kind, entityId: id, summary: data.name, changes });
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, fieldErrors: { [kind === "cost_center" ? "code" : "name"]: [DUPLICATE[kind]] } };
    if (err instanceof StructureError) return { ok: false, fieldErrors: { name: [err.message] } };
    throw err;
  }
  return { ok: true };
}

export async function setStructureItemActive(actor: AuditActor, companyId: string, kind: StructureKind, id: string, isActive: boolean) {
  const table = TABLES[kind];
  await withContext({ companyId }, async (tx) => {
    const [before] = await tx.select().from(table).where(eq(table.id, id));
    if (!before || before.isActive === isActive) return;
    await tx.update(table).set({ isActive } as never).where(eq(table.id, id));
    await recordAudit(tx, actor, {
      companyId,
      action: `${kind}.updated`,
      entityType: kind,
      entityId: id,
      summary: (before as { name: string }).name,
      changes: { isActive: { old: before.isActive, new: isActive } },
    });
  });
}
