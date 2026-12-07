import "server-only";
import { asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { withContext, type Tx } from "@/db/context";
import {
  contract,
  holidayOverride,
  person,
  suspension,
  termination,
} from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { addDays, formatRo } from "@/lib/dates";
import {
  LIQUIDATION_CHECKLIST,
  LIQUIDATION_DEBTS,
  lastWorkedDay,
  leaveEarned,
  suspendedOn,
  suspensionReason,
  terminationBasis,
  type TerminationCategory,
} from "@/lib/employment-events";
import { companyHolidays } from "@/lib/holidays";
import { fullName } from "@/lib/personnel-labels";
import { applyDueEvents } from "./contract-status";
import { dateField, optional } from "./personnel-input";
import { errorsOf, todayIso, type FieldErrors, type Result } from "./personnel";

const fail = (
  fieldErrors: FieldErrors,
): { ok: false; fieldErrors: FieldErrors } => ({ ok: false, fieldErrors });

// Suspension, resumption and termination of a contract (SPEC §6.5).

const text = (max: number) => z.string().max(max, `Maximum ${max} caractere.`);
const days = (label: string) =>
  z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? 0 : v),
    z.coerce
      .number({ error: `${label}: introduceți un număr.` })
      .int(`${label}: număr întreg.`)
      .min(0, `${label}: minimum 0.`)
      .max(400, `${label}: maximum 400.`),
  );

const suspensionInput = z.object({
  reasonCode: z.string().min(1, "Alegeți temeiul."),
  title: optional(text(300)),
  article: optional(text(100)),
  legalBasis: optional(text(500)),
  startDate: dateField("Introduceți data de început."),
  plannedEndDate: optional(dateField()),
  requestNo: optional(text(50)),
  requestDate: optional(dateField()),
  note: optional(text(500)),
});

export async function suspendContract(
  actor: AuditActor,
  companyId: string,
  contractId: string,
  raw: Record<string, unknown>,
  today = todayIso(),
): Promise<Result<{ suspensionId: string }>> {
  const parsed = parseSuspension(raw);
  if (!parsed.ok) return parsed;
  return withContext({ companyId }, (tx) =>
    suspendIn(tx, actor, companyId, contractId, parsed.values, today),
  );
}

type SuspensionValues = {
  reason: NonNullable<ReturnType<typeof suspensionReason>>;
  title: string;
  article: string;
  legal: string;
  d: z.infer<typeof suspensionInput>;
};

/** Inside the caller's transaction (also used by the Excel import). */
export async function suspendIn(
  tx: Tx,
  actor: AuditActor,
  companyId: string,
  contractId: string,
  { reason, title, article, legal, d }: SuspensionValues,
  today: string,
): Promise<Result<{ suspensionId: string }>> {
  const [c] = await tx
    .select()
    .from(contract)
    .where(eq(contract.id, contractId));
  if (!c) return fail({ _form: ["Contractul nu există."] });
  if (c.status === "terminated")
    return fail({ _form: ["Contractul este încetat."] });
  if (d.startDate < c.startDate)
    return fail({
      startDate: [
        "Suspendarea nu poate începe înainte de începerea activității.",
      ],
    });
  const existing = await tx
    .select()
    .from(suspension)
    .where(eq(suspension.contractId, contractId));
  const newEnd = d.plannedEndDate ?? "9999-12-31";
  const overlaps = existing.some((s) => {
    const end = s.resumedOn
      ? addDays(s.resumedOn, -1)
      : (s.plannedEndDate ?? "9999-12-31");
    return d.startDate <= end && s.startDate <= newEnd;
  });
  if (overlaps)
    return fail({
      startDate: ["Există deja o suspendare în această perioadă."],
    });
  const [row] = await tx
    .insert(suspension)
    .values({
      companyId,
      contractId,
      reasonCode: reason.code,
      title,
      article,
      legalBasis: legal,
      startDate: d.startDate,
      plannedEndDate: d.plannedEndDate ?? null,
      requestNo: d.requestNo ?? null,
      requestDate: d.requestDate ?? null,
      note: d.note ?? null,
      createdById: actor.userId,
      createdByName: actor.name,
    })
    .returning({ id: suspension.id });
  await applyDueEvents(tx, today);
  await recordAudit(tx, actor, {
    companyId,
    action: "contract.suspended",
    entityType: "contract",
    entityId: contractId,
    summary: `${c.number}: ${reason.code === "other" ? title : reason.label}, de la ${formatRo(d.startDate)}${d.plannedEndDate ? ` până la ${formatRo(d.plannedEndDate)}` : ""}`,
  });
  return { ok: true as const, suspensionId: row.id };
}

/** Validates a suspension the way the form does; returns the values for suspendIn. */
export function parseSuspension(
  raw: Record<string, unknown>,
):
  | { ok: true; values: SuspensionValues }
  | { ok: false; fieldErrors: FieldErrors } {
  const parsed = suspensionInput.safeParse(raw);
  if (!parsed.success) return fail(errorsOf(parsed.error));
  const d = parsed.data;
  const reason = suspensionReason(d.reasonCode);
  if (!reason) return fail({ reasonCode: ["Temei necunoscut."] });
  const title = reason.code === "other" ? d.title : reason.title;
  const legal = reason.code === "other" ? d.legalBasis : reason.legal;
  const article = reason.code === "other" ? d.article : reason.article;
  const errors: FieldErrors = {};
  if (!title) errors.title = ["Completați motivul (apare în decizie)."];
  if (!legal) errors.legalBasis = ["Completați temeiul legal."];
  if (!article) errors.article = ["Completați articolul."];
  if (d.plannedEndDate && d.plannedEndDate < d.startDate)
    errors.plannedEndDate = ["Data de final este înainte de data de început."];
  if (Object.keys(errors).length) return fail(errors);
  return {
    ok: true,
    values: { reason, title: title!, article: article!, legal: legal!, d },
  };
}

/** Ends a suspension: `resumedOn` is the first day back at work. */
export async function endSuspension(
  actor: AuditActor,
  companyId: string,
  suspensionId: string,
  resumedOn: string,
  today = todayIso(),
): Promise<Result> {
  if (!dateField().safeParse(resumedOn).success)
    return fail({ resumedOn: ["Introduceți data reluării activității."] });
  return withContext({ companyId }, (tx) =>
    endSuspensionIn(tx, actor, companyId, suspensionId, resumedOn, today),
  );
}

/** Inside the caller's transaction (also used by the Excel import). */
export async function endSuspensionIn(
  tx: Tx,
  actor: AuditActor,
  companyId: string,
  suspensionId: string,
  resumedOn: string,
  today: string,
): Promise<Result> {
  const [s] = await tx
    .select()
    .from(suspension)
    .where(eq(suspension.id, suspensionId));
  if (!s) return fail({ _form: ["Suspendarea nu există."] });
  if (resumedOn <= s.startDate)
    return fail({
      resumedOn: ["Reluarea trebuie să fie după începutul suspendării."],
    });
  await tx
    .update(suspension)
    .set({ resumedOn })
    .where(eq(suspension.id, suspensionId));
  await applyDueEvents(tx, today);
  await recordAudit(tx, actor, {
    companyId,
    action: "contract.resumed",
    entityType: "contract",
    entityId: s.contractId,
    summary: `Reluarea activității de la ${formatRo(resumedOn)}`,
  });
  return { ok: true as const };
}

// ---------------------------------------------------------------- termination

const terminationInput = z.object({
  basisCode: z.string().min(1, "Alegeți temeiul legal."),
  legalBasis: optional(text(500)),
  category: optional(
    z.enum(["voluntary", "employer", "law"], "Alegeți categoria."),
  ),
  terminationDate: dateField("Introduceți data încetării."),
  requestNo: optional(text(50)),
  requestDate: optional(dateField()),
  leaveDue: days("CO cuvenit"),
  leaveTaken: days("CO efectuat"),
  leaveToCompensate: days("CO de compensat"),
  unpaidLeaveDays: days("Concediu fără plată"),
  unexcusedAbsenceDays: days("Absențe nemotivate"),
  sickLeaveDays: days("Concediu medical"),
  note: optional(text(1000)),
});

/** Values the termination form starts from: dates, leave balance, holidays for the live calculation. */
export async function terminationDefaults(
  companyId: string,
  contractId: string,
  today = todayIso(),
) {
  return withContext({ companyId }, async (tx) => {
    const [c] = await tx
      .select()
      .from(contract)
      .where(eq(contract.id, contractId));
    if (!c) return null;
    const overrides = await tx
      .select({
        date: holidayOverride.date,
        kind: holidayOverride.kind,
        name: holidayOverride.name,
      })
      .from(holidayOverride);
    const year = Number(today.slice(0, 4));
    const holidays = [year - 1, year, year + 1].flatMap((y) =>
      companyHolidays(y, overrides).map((h) => h.date),
    );
    return {
      contract: c,
      holidays,
      leaveDueToday: leaveEarned(
        c.annualLeaveDays,
        c.startDate,
        lastWorkedDay(today),
      ),
    };
  });
}

export async function terminateContract(
  actor: AuditActor,
  companyId: string,
  contractId: string,
  raw: Record<string, unknown>,
  today = todayIso(),
): Promise<Result<{ terminationId: string }>> {
  const parsed = parseTermination(raw);
  if (!parsed.ok) return parsed;
  try {
    return await withContext({ companyId }, (tx) =>
      terminateIn(tx, actor, companyId, contractId, parsed.values, today),
    );
  } catch (err) {
    const e = err as { code?: string; cause?: { code?: string } };
    if (e?.code === "23505" || e?.cause?.code === "23505")
      return fail({
        _form: ["Încetarea acestui contract a fost deja înregistrată."],
      });
    throw err;
  }
}

type TerminationValues = {
  basis: NonNullable<ReturnType<typeof terminationBasis>>;
  legal: string;
  category: TerminationCategory;
  d: z.infer<typeof terminationInput>;
};

/** Validates a termination the way the form does; returns the values for terminateIn. */
export function parseTermination(
  raw: Record<string, unknown>,
):
  | { ok: true; values: TerminationValues }
  | { ok: false; fieldErrors: FieldErrors } {
  const parsed = terminationInput.safeParse(raw);
  if (!parsed.success) return fail(errorsOf(parsed.error));
  const d = parsed.data;
  const basis = terminationBasis(d.basisCode);
  if (!basis) return fail({ basisCode: ["Temei necunoscut."] });
  const legal = basis.code === "other" ? d.legalBasis : basis.legal;
  const category: TerminationCategory | undefined =
    basis.code === "other" ? d.category : basis.category;
  const errors: FieldErrors = {};
  if (!legal) errors.legalBasis = ["Scrieți temeiul legal (apare în decizie)."];
  if (!category)
    errors.category = [
      "Alegeți categoria (folosită în raportul de fluctuație).",
    ];
  if (basis.usesNotice && !d.requestDate)
    errors.requestDate = ["La demisie, introduceți data cererii."];
  if (Object.keys(errors).length) return fail(errors);
  return { ok: true, values: { basis, legal: legal!, category: category!, d } };
}

/** Inside the caller's transaction (also used by the Excel import). */
export async function terminateIn(
  tx: Tx,
  actor: AuditActor,
  companyId: string,
  contractId: string,
  { basis, legal, category, d }: TerminationValues,
  today: string,
): Promise<Result<{ terminationId: string }>> {
  const [c] = await tx
    .select()
    .from(contract)
    .where(eq(contract.id, contractId));
  if (!c) return fail({ _form: ["Contractul nu există."] });
  if (c.status === "terminated")
    return fail({ _form: ["Contractul este deja încetat."] });
  if (d.terminationDate <= c.startDate)
    return fail({
      terminationDate: [
        "Data încetării trebuie să fie după data începerii activității.",
      ],
    });
  const [row] = await tx
    .insert(termination)
    .values({
      companyId,
      contractId,
      terminationDate: d.terminationDate,
      lastWorkedDay: lastWorkedDay(d.terminationDate),
      basisCode: basis.code,
      legalBasis: legal,
      category,
      requestNo: d.requestNo ?? null,
      requestDate: d.requestDate ?? null,
      leaveDue: d.leaveDue,
      leaveTaken: d.leaveTaken,
      leaveToCompensate: d.leaveToCompensate,
      unpaidLeaveDays: d.unpaidLeaveDays,
      unexcusedAbsenceDays: d.unexcusedAbsenceDays,
      sickLeaveDays: d.sickLeaveDays,
      note: d.note ?? null,
      createdById: actor.userId,
      createdByName: actor.name,
    })
    .returning({ id: termination.id });
  await applyDueEvents(tx, today);
  const [p] = await tx.select().from(person).where(eq(person.id, c.personId));
  await recordAudit(tx, actor, {
    companyId,
    action: "contract.terminated",
    entityType: "contract",
    entityId: contractId,
    summary: `${p ? fullName(p) : ""} – ${c.number}: ${basis.code === "other" ? legal : basis.label}, data încetării ${formatRo(d.terminationDate)}`,
  });
  return { ok: true as const, terminationId: row.id };
}

/** Liquidation checklist, manual debts and figures (SPEC §6.5). */
export async function updateLiquidation(
  actor: AuditActor,
  companyId: string,
  terminationId: string,
  raw: Record<string, unknown>,
): Promise<Result> {
  const numbers = z
    .object({
      leaveDue: days("CO cuvenit"),
      leaveTaken: days("CO efectuat"),
      leaveToCompensate: days("CO de compensat"),
      unpaidLeaveDays: days("Concediu fără plată"),
      unexcusedAbsenceDays: days("Absențe nemotivate"),
      sickLeaveDays: days("Concediu medical"),
      note: optional(text(1000)),
    })
    .safeParse(raw);
  if (!numbers.success)
    return { ok: false, fieldErrors: errorsOf(numbers.error) };
  const debts: Record<string, string> = {};
  const errors: Record<string, string[]> = {};
  for (const { key } of LIQUIDATION_DEBTS) {
    const v = String(raw[key] ?? "")
      .trim()
      .replace(",", ".");
    if (!v) continue;
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) errors[key] = ["Sumă invalidă."];
    else debts[key] = v;
  }
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
  const checklist = Object.fromEntries(
    LIQUIDATION_CHECKLIST.map(({ key }) => [key, raw[`check_${key}`] === "on"]),
  );
  return withContext({ companyId }, async (tx) => {
    const [t] = await tx
      .select()
      .from(termination)
      .where(eq(termination.id, terminationId));
    if (!t) return fail({ _form: ["Încetarea nu există."] });
    const { note, ...figures } = numbers.data;
    await tx
      .update(termination)
      .set({ ...figures, note: note ?? null, debts, checklist })
      .where(eq(termination.id, terminationId));
    await recordAudit(tx, actor, {
      companyId,
      action: "termination.liquidation_updated",
      entityType: "contract",
      entityId: t.contractId,
      summary: "Lichidare actualizată",
    });
    return { ok: true as const };
  });
}

/** Undo a termination recorded by mistake: the contract becomes active again. */
export async function cancelTermination(
  actor: AuditActor,
  companyId: string,
  terminationId: string,
  today = todayIso(),
) {
  await withContext({ companyId }, async (tx) => {
    const [t] = await tx
      .select()
      .from(termination)
      .where(eq(termination.id, terminationId));
    if (!t) return;
    await tx.delete(termination).where(eq(termination.id, terminationId));
    await tx
      .update(contract)
      .set({ status: "active", updatedAt: new Date() })
      .where(eq(contract.id, t.contractId));
    await applyDueEvents(tx, today);
    await recordAudit(tx, actor, {
      companyId,
      action: "termination.cancelled",
      entityType: "contract",
      entityId: t.contractId,
      summary: `Încetarea din ${formatRo(t.terminationDate)} a fost anulată`,
    });
  });
}

export async function eventsOfPerson(
  companyId: string,
  contractIds: string[],
  today = todayIso(),
) {
  if (!contractIds.length) return { suspensions: [], terminations: [] };
  return withContext({ companyId }, async (tx) => {
    const suspensions = await tx
      .select()
      .from(suspension)
      .where(inArray(suspension.contractId, contractIds))
      .orderBy(desc(suspension.startDate));
    const terminations = await tx
      .select()
      .from(termination)
      .where(inArray(termination.contractId, contractIds))
      .orderBy(asc(termination.terminationDate));
    return {
      suspensions: suspensions.map((s) => ({
        ...s,
        current: suspendedOn(s, today),
        open: !s.resumedOn,
      })),
      terminations,
    };
  });
}

/** Suspensions still waiting for a resumption decision (no return date yet). */
export async function openSuspensions(companyId: string) {
  return withContext({ companyId }, (tx) =>
    tx
      .select({
        id: suspension.id,
        contractId: suspension.contractId,
        title: suspension.title,
        startDate: suspension.startDate,
        plannedEndDate: suspension.plannedEndDate,
      })
      .from(suspension)
      .where(isNull(suspension.resumedOn))
      .orderBy(asc(suspension.startDate)),
  );
}
