import type { FieldChanges } from "@/db/schema";
import { auditLog } from "@/db/schema";
import type { Tx } from "@/db/context";

const normalise = (v: unknown) => (v === undefined || v === "" ? null : v instanceof Date ? v.toISOString() : v);

/** Field-by-field differences between two versions of a record (old → new). */
export function diffFields(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  fields?: string[],
): FieldChanges {
  const keys = fields ?? [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  const changes: FieldChanges = {};
  for (const key of keys) {
    const oldValue = normalise(before?.[key]);
    const newValue = normalise(after?.[key]);
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) changes[key] = { old: oldValue, new: newValue };
  }
  return changes;
}

export type AuditActor = { userId: string; name: string; ipAddress?: string | null; userAgent?: string | null };

export type AuditEntry = {
  companyId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string | null;
  changes?: FieldChanges | null;
};

/** Appends an entry to the audit log inside the caller's transaction. */
export async function recordAudit(tx: Tx, actor: AuditActor, entry: AuditEntry) {
  await tx.insert(auditLog).values({
    companyId: entry.companyId,
    actorUserId: actor.userId,
    actorName: actor.name,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    summary: entry.summary ?? null,
    changes: entry.changes && Object.keys(entry.changes).length ? entry.changes : null,
    ipAddress: actor.ipAddress ?? null,
    userAgent: actor.userAgent ?? null,
  });
}
