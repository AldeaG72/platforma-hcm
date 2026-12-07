import "server-only";
import { and, count, desc, eq, isNull, type SQL } from "drizzle-orm";
import { withContext, type DbContext } from "@/db/context";
import { auditLog, company } from "@/db/schema";

export const AUDIT_PAGE_SIZE = 50;

export async function listAudit(
  ctx: DbContext,
  opts: { companyId?: string | null; onlyPlatform?: boolean; page?: number },
) {
  const page = Math.max(1, opts.page ?? 1);
  const filters: SQL[] = [];
  if (opts.companyId) filters.push(eq(auditLog.companyId, opts.companyId));
  if (opts.onlyPlatform) filters.push(isNull(auditLog.companyId));
  const where = filters.length ? and(...filters) : undefined;
  return withContext(ctx, async (tx) => {
    const rows = await tx
      .select({
        id: auditLog.id,
        createdAt: auditLog.createdAt,
        actorName: auditLog.actorName,
        action: auditLog.action,
        entityType: auditLog.entityType,
        entityId: auditLog.entityId,
        summary: auditLog.summary,
        changes: auditLog.changes,
        ipAddress: auditLog.ipAddress,
        companyName: company.name,
      })
      .from(auditLog)
      .leftJoin(company, eq(company.id, auditLog.companyId))
      .where(where)
      .orderBy(desc(auditLog.id))
      .limit(AUDIT_PAGE_SIZE)
      .offset((page - 1) * AUDIT_PAGE_SIZE);
    const [{ total }] = await tx.select({ total: count() }).from(auditLog).where(where);
    return { rows, total, page, pages: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)) };
  });
}
