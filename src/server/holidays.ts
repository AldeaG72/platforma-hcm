import "server-only";
import { and, asc, between, eq } from "drizzle-orm";
import { z } from "zod";
import { withContext } from "@/db/context";
import { holidayOverride } from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { parseIso } from "@/lib/dates";
import { companyHolidays, isLegalHoliday } from "@/lib/holidays";

export async function listCompanyHolidays(companyId: string, year: number) {
  const overrides = await withContext({ companyId }, (tx) =>
    tx
      .select()
      .from(holidayOverride)
      .where(between(holidayOverride.date, `${year}-01-01`, `${year}-12-31`))
      .orderBy(asc(holidayOverride.date)),
  );
  return { holidays: companyHolidays(year, overrides), overrides };
}

export const overrideInput = z
  .object({
    date: z.string().refine((d) => {
      try {
        parseIso(d);
        return true;
      } catch {
        return false;
      }
    }, "Dată invalidă."),
    kind: z.enum(["added", "removed"]),
    name: z.string().trim().max(200).default(""),
    reason: z.string().trim().max(300).default(""),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "added" && !v.name) ctx.addIssue({ code: "custom", path: ["name"], message: "Denumirea zilei este obligatorie." });
    if (v.kind === "added" && isLegalHoliday(v.date))
      ctx.addIssue({ code: "custom", path: ["date"], message: "Ziua este deja sărbătoare legală." });
    if (v.kind === "removed" && !isLegalHoliday(v.date))
      ctx.addIssue({ code: "custom", path: ["date"], message: "Ziua nu este sărbătoare legală." });
    if (v.kind === "removed" && !v.reason)
      ctx.addIssue({ code: "custom", path: ["reason"], message: "Motivul este obligatoriu." });
  });

export async function addHolidayOverride(actor: AuditActor, companyId: string, raw: Record<string, unknown>) {
  const parsed = overrideInput.safeParse(raw);
  if (!parsed.success) return { ok: false as const, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  const v = parsed.data;
  const name = v.kind === "removed" ? "Scoasă din calendar" : v.name;
  try {
    await withContext({ companyId }, async (tx) => {
      await tx.insert(holidayOverride).values({ companyId, date: v.date, kind: v.kind, name, reason: v.reason || null });
      await recordAudit(tx, actor, {
        companyId,
        action: v.kind === "added" ? "holiday.added" : "holiday.removed",
        entityType: "holiday",
        entityId: v.date,
        summary: [v.date, name, v.reason].filter(Boolean).join(" – "),
      });
    });
  } catch (err) {
    const e = err as { cause?: { code?: string } };
    if (e?.cause?.code === "23505") return { ok: false as const, fieldErrors: { date: ["Există deja o corecție pentru această zi."] } };
    throw err;
  }
  return { ok: true as const };
}

export async function deleteHolidayOverride(actor: AuditActor, companyId: string, id: string) {
  await withContext({ companyId }, async (tx) => {
    const [row] = await tx.delete(holidayOverride).where(and(eq(holidayOverride.id, id))).returning();
    if (!row) return;
    await recordAudit(tx, actor, {
      companyId,
      action: "holiday.restored",
      entityType: "holiday",
      entityId: row.date,
      summary: `${row.date} – ${row.name}`,
    });
  });
}
