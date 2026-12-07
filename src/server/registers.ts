import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { withContext } from "@/db/context";
import { generatedDocument, person, register, registerEntry } from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { REGISTER_KINDS, REGISTER_LABELS, suggestedNumber, type RegisterKind } from "@/lib/employment-events";
import { fullName } from "@/lib/personnel-labels";
import { ensureRegister } from "./hr-documents";
import { dateField, optional } from "./personnel-input";
import { errorsOf, type Result } from "./personnel";

// Registers (SPEC §6.7): numbers are typed in by HR; the register shows the
// last number used as a reference and warns about duplicates.

export const isRegisterKind = (v: string): v is RegisterKind => (REGISTER_KINDS as string[]).includes(v);

export async function registerOverview(companyId: string) {
  return withContext({ companyId }, async (tx) => {
    const out = [];
    for (const kind of REGISTER_KINDS) {
      const reg = await ensureRegister(tx, companyId, kind);
      const numbers = (await tx.select({ n: registerEntry.number }).from(registerEntry).where(eq(registerEntry.registerId, reg.id))).map((r) => r.n);
      out.push({
        kind,
        label: REGISTER_LABELS[kind],
        startNumber: reg.startNumber,
        count: numbers.length,
        lastNumber: numbers.length ? Math.max(...numbers) : null,
        suggested: suggestedNumber(reg.startNumber, numbers),
      });
    }
    return out;
  });
}

export async function registerEntries(companyId: string, kind: RegisterKind) {
  return withContext({ companyId }, async (tx) => {
    const reg = await ensureRegister(tx, companyId, kind);
    const rows = await tx
      .select({
        id: registerEntry.id,
        number: registerEntry.number,
        entryDate: registerEntry.entryDate,
        subject: registerEntry.subject,
        counterpart: registerEntry.counterpart,
        personId: registerEntry.personId,
        lastName: person.lastName,
        firstName: person.firstName,
        generatedDocumentId: registerEntry.generatedDocumentId,
        generatedTitle: generatedDocument.title,
        createdByName: registerEntry.createdByName,
      })
      .from(registerEntry)
      .leftJoin(person, eq(person.id, registerEntry.personId))
      .leftJoin(generatedDocument, eq(generatedDocument.id, registerEntry.generatedDocumentId))
      .where(eq(registerEntry.registerId, reg.id))
      .orderBy(desc(registerEntry.number), desc(registerEntry.createdAt));
    const counts = new Map<number, number>();
    for (const r of rows) counts.set(r.number, (counts.get(r.number) ?? 0) + 1);
    return {
      register: reg,
      entries: rows.map((r) => ({ ...r, personName: r.lastName ? fullName({ lastName: r.lastName, firstName: r.firstName! }) : null, duplicate: (counts.get(r.number) ?? 0) > 1 })),
    };
  });
}

const entryInput = z.object({
  number: z.coerce.number({ error: "Introduceți numărul." }).int("Număr întreg.").min(1, "Minimum 1.").max(9_999_999, "Număr prea mare."),
  entryDate: dateField("Introduceți data."),
  subject: z.string().trim().min(1, "Completați obiectul.").max(300),
  counterpart: optional(z.string().max(200)),
  personId: optional(z.uuid()),
  generatedDocumentId: optional(z.uuid()),
});

export type EntryResult = Result | { ok: false; fieldErrors: Record<string, string[]>; duplicate: true; message: string };

export async function addRegisterEntry(actor: AuditActor, companyId: string, kind: RegisterKind, raw: Record<string, unknown>): Promise<EntryResult> {
  const parsed = entryInput.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: errorsOf(parsed.error) };
  const d = parsed.data;
  return withContext({ companyId }, async (tx): Promise<EntryResult> => {
    const reg = await ensureRegister(tx, companyId, kind);
    const [dup] = await tx.select({ id: registerEntry.id }).from(registerEntry).where(and(eq(registerEntry.registerId, reg.id), eq(registerEntry.number, d.number)));
    if (dup && raw.confirmDuplicate !== "on") {
      return { ok: false, duplicate: true, message: `Numărul ${d.number} este deja folosit în registru. Bifați confirmarea dacă vreți totuși să-l folosiți.`, fieldErrors: { number: ["Număr deja folosit."] } };
    }
    if (d.number < reg.startNumber && raw.confirmDuplicate !== "on") {
      return { ok: false, duplicate: true, message: `Numărul este mai mic decât numărul de pornire (${reg.startNumber}). Bifați confirmarea dacă este corect.`, fieldErrors: { number: ["Sub numărul de pornire."] } };
    }
    if (d.personId) {
      const [p] = await tx.select({ id: person.id }).from(person).where(eq(person.id, d.personId));
      if (!p) return { ok: false, fieldErrors: { personId: ["Persoana nu există."] } };
    }
    if (d.generatedDocumentId) {
      const [g] = await tx.select({ id: generatedDocument.id }).from(generatedDocument).where(eq(generatedDocument.id, d.generatedDocumentId));
      if (!g) return { ok: false, fieldErrors: { generatedDocumentId: ["Documentul nu există."] } };
    }
    const [row] = await tx
      .insert(registerEntry)
      .values({
        companyId,
        registerId: reg.id,
        number: d.number,
        entryDate: d.entryDate,
        subject: d.subject,
        counterpart: d.counterpart ?? null,
        personId: d.personId ?? null,
        generatedDocumentId: d.generatedDocumentId ?? null,
        createdById: actor.userId,
        createdByName: actor.name,
      })
      .returning({ id: registerEntry.id });
    await recordAudit(tx, actor, { companyId, action: "register.entry_added", entityType: "register", entityId: row.id, summary: `${REGISTER_LABELS[kind]} nr. ${d.number}: ${d.subject}` });
    return { ok: true };
  });
}

export async function setStartNumber(actor: AuditActor, companyId: string, kind: RegisterKind, raw: unknown): Promise<Result> {
  const n = z.coerce.number().int().min(1).max(9_999_999).safeParse(raw);
  if (!n.success) return { ok: false, fieldErrors: { startNumber: ["Introduceți un număr întreg pozitiv."] } };
  return withContext({ companyId }, async (tx) => {
    const reg = await ensureRegister(tx, companyId, kind);
    await tx.update(register).set({ startNumber: n.data }).where(eq(register.id, reg.id));
    await recordAudit(tx, actor, { companyId, action: "register.start_number", entityType: "register", entityId: reg.id, summary: `${REGISTER_LABELS[kind]}: număr de pornire ${n.data}`, changes: { startNumber: { old: reg.startNumber, new: n.data } } });
    return { ok: true as const };
  });
}
