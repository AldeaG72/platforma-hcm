import "server-only";
import { and, asc, desc, eq, inArray, max, ne } from "drizzle-orm";
import { z } from "zod";
import { withContext, type Tx } from "@/db/context";
import {
  contract,
  documentCategory,
  documentRequest,
  documentRequestEvent,
  documentRequestType,
  employeeDocument,
  generatedDocument,
  person,
  registerEntry,
} from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { nextRequestStatus, REQUEST_STATUS_LABELS, type RequestAction, type RequestActor, type RequestRoute, type RequestStatus } from "@/lib/payroll";
import { fullName } from "@/lib/personnel-labels";
import { isTemplateCode } from "@/lib/template-catalog";
import { MAX_FILE_BYTES, readPrivateFile, removePrivateFile, sniffType, uploadDocument, writePrivateFile } from "./documents";
import { attachSignedCopy, ensureRegister } from "./hr-documents";
import { AccessError } from "./leave";
import { ensureDocumentCategories, errorsOf, todayIso, type Result } from "./personnel";

// Document requests (SPEC §6.13): the employee asks for a certificate from a
// catalog; HR validates it and either produces it (HR-only route) or sends it
// to the payroll provider (outsourcing route), checks what comes back, registers,
// signs, scans and uploads it; the employee then finds it in their documents.

export type RequestActorCtx = { audit: AuditActor; companyId: string; role: RequestActor; personId?: string | null };

export const DEFAULT_REQUEST_TYPES: { key: string; name: string; route: RequestRoute; templateCode?: string; askPeriod?: boolean }[] = [
  { key: "employee", name: "Adeverință de salariat", route: "hr_only", templateCode: "certificate_employee" },
  { key: "income", name: "Adeverință de venit", route: "outsourcing", askPeriod: true },
  { key: "doctor", name: "Adeverință pentru medicul de familie", route: "outsourcing" },
  { key: "contributions", name: "Adeverință de stagiu de cotizare", route: "outsourcing", askPeriod: true },
  { key: "seniority", name: "Adeverință de vechime", route: "outsourcing" },
  { key: "reges", name: "Extras REGES", route: "outsourcing" },
];

export async function ensureRequestTypes(tx: Tx, companyId: string) {
  const [any] = await tx.select({ id: documentRequestType.id }).from(documentRequestType).limit(1);
  if (any) return;
  await tx
    .insert(documentRequestType)
    .values(DEFAULT_REQUEST_TYPES.map((t, i) => ({ companyId, key: t.key, name: t.name, route: t.route, templateCode: t.templateCode ?? null, askPeriod: t.askPeriod ?? false, sortOrder: (i + 1) * 10 })))
    .onConflictDoNothing();
}

// ---------------------------------------------------------------- types (settings)

export async function listRequestTypes(companyId: string, opts: { activeOnly?: boolean } = {}) {
  return withContext({ companyId }, async (tx) => {
    await ensureRequestTypes(tx, companyId);
    const rows = await tx.select().from(documentRequestType).orderBy(asc(documentRequestType.sortOrder), asc(documentRequestType.name));
    return opts.activeOnly ? rows.filter((r) => r.isActive) : rows;
  });
}

const typeInput = z.object({
  name: z.string().trim().min(2, "Completați denumirea.").max(150),
  route: z.enum(["hr_only", "outsourcing"], { message: "Alegeți traseul." }),
  templateCode: z.string().optional(),
  askPeriod: z.string().optional(),
});

export async function createRequestType(actor: AuditActor, companyId: string, raw: Record<string, unknown>): Promise<Result> {
  const p = typeInput.safeParse(raw);
  if (!p.success) return { ok: false, fieldErrors: errorsOf(p.error) };
  const templateCode = p.data.route === "hr_only" && p.data.templateCode && isTemplateCode(p.data.templateCode) ? p.data.templateCode : null;
  return withContext({ companyId }, async (tx) => {
    await ensureRequestTypes(tx, companyId);
    const [dup] = await tx.select({ id: documentRequestType.id }).from(documentRequestType).where(eq(documentRequestType.name, p.data.name));
    if (dup) return { ok: false, fieldErrors: { name: ["Există deja un tip cu această denumire."] } };
    const [{ m }] = await tx.select({ m: max(documentRequestType.sortOrder) }).from(documentRequestType);
    const [row] = await tx
      .insert(documentRequestType)
      .values({ companyId, key: `custom_${crypto.randomUUID().slice(0, 8)}`, name: p.data.name, route: p.data.route, templateCode, askPeriod: p.data.askPeriod === "on", sortOrder: (m ?? 0) + 10 })
      .returning({ id: documentRequestType.id });
    await recordAudit(tx, actor, { companyId, action: "document_request_type.created", entityType: "document_request_type", entityId: row.id, summary: `Tip de solicitare: ${p.data.name}` });
    return { ok: true };
  });
}

export async function updateRequestType(actor: AuditActor, companyId: string, id: string, raw: Record<string, unknown>): Promise<Result> {
  const route = raw.route === "hr_only" || raw.route === "outsourcing" ? raw.route : null;
  return withContext({ companyId }, async (tx) => {
    const [t] = await tx.select().from(documentRequestType).where(eq(documentRequestType.id, id));
    if (!t) return { ok: false, fieldErrors: {}, message: "Tipul nu există." };
    const set: Partial<typeof documentRequestType.$inferInsert> = {};
    if (route) set.route = route;
    if (raw.isActive === "on" || raw.isActive === "off") set.isActive = raw.isActive === "on";
    if (!Object.keys(set).length) return { ok: true };
    await tx.update(documentRequestType).set(set).where(eq(documentRequestType.id, id));
    await recordAudit(tx, actor, {
      companyId,
      action: "document_request_type.updated",
      entityType: "document_request_type",
      entityId: id,
      summary: `${t.name}: ${set.route ? `traseu ${set.route === "hr_only" ? "doar HR" : "cu outsourcing"}` : ""}${set.isActive !== undefined ? (set.isActive ? " activat" : " dezactivat") : ""}`.trim(),
    });
    return { ok: true };
  });
}

// ---------------------------------------------------------------- shared

async function loadRequest(tx: Tx, id: string) {
  const [row] = await tx
    .select({ r: documentRequest, type: documentRequestType, lastName: person.lastName, firstName: person.firstName, cnp: person.cnp, employeeNo: contract.employeeNo, jobTitle: contract.jobTitle })
    .from(documentRequest)
    .innerJoin(documentRequestType, eq(documentRequestType.id, documentRequest.typeId))
    .innerJoin(person, eq(person.id, documentRequest.personId))
    .innerJoin(contract, eq(contract.id, documentRequest.contractId))
    .where(eq(documentRequest.id, id));
  return row ?? null;
}

const roleLabel = (r: RequestActor) => (r === "hr" ? "HR" : r === "provider" ? "Furnizor payroll" : "Angajat");

async function move(tx: Tx, actor: RequestActorCtx, id: string, action: RequestAction, opts: { message?: string; set?: Partial<typeof documentRequest.$inferInsert> } = {}): Promise<{ ok: true; to: RequestStatus } | { ok: false; message: string }> {
  const row = await loadRequest(tx, id);
  if (!row) return { ok: false, message: "Solicitarea nu există." };
  if (actor.role === "employee" && row.r.personId !== actor.personId) return { ok: false, message: "Solicitarea nu există." };
  const from = row.r.status as RequestStatus;
  const to = nextRequestStatus(row.type.route as RequestRoute, from, action, actor.role);
  if (!to) return { ok: false, message: `Operațiunea nu este posibilă când solicitarea este „${REQUEST_STATUS_LABELS[from]}”.` };
  await tx.update(documentRequest).set({ status: to, updatedAt: new Date(), ...opts.set }).where(eq(documentRequest.id, id));
  await tx.insert(documentRequestEvent).values({ companyId: actor.companyId, requestId: id, action, fromStatus: from, toStatus: to, message: opts.message || null, byName: actor.audit.name, byRole: roleLabel(actor.role) });
  await recordAudit(tx, actor.audit, {
    companyId: actor.companyId,
    action: `document_request.${action}`,
    entityType: "document_request",
    entityId: id,
    summary: `${row.type.name} – ${fullName(row)}: ${REQUEST_STATUS_LABELS[from]} → ${REQUEST_STATUS_LABELS[to]}${opts.message ? ` (${opts.message.slice(0, 200)})` : ""}`,
  });
  return { ok: true, to };
}

// ---------------------------------------------------------------- employee

export async function myRequests(actor: RequestActorCtx) {
  if (actor.role !== "employee" || !actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    await ensureRequestTypes(tx, actor.companyId);
    const rows = await tx
      .select({ r: documentRequest, typeName: documentRequestType.name, route: documentRequestType.route, employeeNo: contract.employeeNo })
      .from(documentRequest)
      .innerJoin(documentRequestType, eq(documentRequestType.id, documentRequest.typeId))
      .innerJoin(contract, eq(contract.id, documentRequest.contractId))
      .where(eq(documentRequest.personId, actor.personId!))
      .orderBy(desc(documentRequest.createdAt));
    const events = rows.length
      ? await tx.select().from(documentRequestEvent).where(inArray(documentRequestEvent.requestId, rows.map((r) => r.r.id))).orderBy(asc(documentRequestEvent.createdAt))
      : [];
    const types = await tx.select().from(documentRequestType).where(eq(documentRequestType.isActive, true)).orderBy(asc(documentRequestType.sortOrder));
    const contracts = await tx.select({ id: contract.id, employeeNo: contract.employeeNo, jobTitle: contract.jobTitle }).from(contract).where(and(eq(contract.personId, actor.personId!), ne(contract.status, "terminated")));
    return {
      requests: rows.map((r) => ({ ...r.r, typeName: r.typeName, employeeNo: r.employeeNo, rejectReason: events.filter((e) => e.requestId === r.r.id && e.toStatus === "rejected").at(-1)?.message ?? null })),
      types,
      contracts,
    };
  });
}

const requestInput = z
  .object({
    typeId: z.uuid({ message: "Alegeți documentul." }),
    contractId: z.string().optional(),
    purpose: z.string().trim().max(300).optional(),
    periodFrom: z.string().optional(),
    periodTo: z.string().optional(),
    copies: z.coerce.number({ message: "Număr invalid." }).int("Număr întreg.").min(1, "Minimum 1.").max(10, "Maximum 10."),
    note: z.string().trim().max(1000).optional(),
  })
  .superRefine((v, ctx) => {
    const d = /^\d{4}-\d{2}-\d{2}$/;
    if (v.periodFrom && !d.test(v.periodFrom)) ctx.addIssue({ code: "custom", path: ["periodFrom"], message: "Dată invalidă." });
    if (v.periodTo && !d.test(v.periodTo)) ctx.addIssue({ code: "custom", path: ["periodTo"], message: "Dată invalidă." });
    if (v.periodFrom && v.periodTo && v.periodFrom > v.periodTo) ctx.addIssue({ code: "custom", path: ["periodTo"], message: "Sfârșitul perioadei este înaintea începutului." });
  });

export async function createRequest(actor: RequestActorCtx, raw: Record<string, unknown>): Promise<Result<{ id: string }>> {
  if (actor.role !== "employee" || !actor.personId) throw new AccessError();
  const p = requestInput.safeParse({ ...raw, copies: raw.copies || 1 });
  if (!p.success) return { ok: false, fieldErrors: errorsOf(p.error) };
  const d = p.data;
  return withContext({ companyId: actor.companyId }, async (tx): Promise<Result<{ id: string }>> => {
    const [type] = await tx.select().from(documentRequestType).where(and(eq(documentRequestType.id, d.typeId), eq(documentRequestType.isActive, true)));
    if (!type) return { ok: false, fieldErrors: { typeId: ["Alegeți documentul."] } };
    if (type.askPurpose && !d.purpose) return { ok: false, fieldErrors: { purpose: ["Scrieți scopul (ex. „pentru bancă”)."] } };
    if (type.askPeriod && (!d.periodFrom || !d.periodTo)) return { ok: false, fieldErrors: { periodFrom: ["Alegeți perioada."] } };
    const contracts = await tx.select({ id: contract.id }).from(contract).where(and(eq(contract.personId, actor.personId!), ne(contract.status, "terminated")));
    const contractId = d.contractId && contracts.some((c) => c.id === d.contractId) ? d.contractId : contracts.length === 1 ? contracts[0].id : null;
    if (!contractId) return { ok: false, fieldErrors: { contractId: ["Alegeți contractul."] } };
    const [row] = await tx
      .insert(documentRequest)
      .values({
        companyId: actor.companyId,
        personId: actor.personId!,
        contractId,
        typeId: type.id,
        purpose: d.purpose || null,
        periodFrom: type.askPeriod ? d.periodFrom || null : null,
        periodTo: type.askPeriod ? d.periodTo || null : null,
        copies: d.copies,
        note: d.note || null,
        createdByName: actor.audit.name,
      })
      .returning({ id: documentRequest.id });
    await tx.insert(documentRequestEvent).values({ companyId: actor.companyId, requestId: row.id, action: "created", toStatus: "new", message: null, byName: actor.audit.name, byRole: "Angajat" });
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "document_request.created", entityType: "document_request", entityId: row.id, summary: `Solicitare: ${type.name}` });
    return { ok: true, id: row.id };
  });
}

export async function cancelRequest(actor: RequestActorCtx, id: string) {
  return withContext({ companyId: actor.companyId }, (tx) => move(tx, actor, id, "cancel", { message: actor.role === "employee" ? "Anulată de angajat" : undefined }));
}

// ---------------------------------------------------------------- HR board

/** The HR "CRM" (SPEC §6.13): all requests with their age, by status. */
export async function requestBoard(actor: RequestActorCtx, opts: { closedDays?: number } = {}) {
  if (actor.role !== "hr") throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    await ensureRequestTypes(tx, actor.companyId);
    const rows = await tx
      .select({ r: documentRequest, typeName: documentRequestType.name, route: documentRequestType.route, lastName: person.lastName, firstName: person.firstName, employeeNo: contract.employeeNo })
      .from(documentRequest)
      .innerJoin(documentRequestType, eq(documentRequestType.id, documentRequest.typeId))
      .innerJoin(person, eq(person.id, documentRequest.personId))
      .innerJoin(contract, eq(contract.id, documentRequest.contractId))
      .orderBy(asc(documentRequest.createdAt));
    const since = Date.now() - (opts.closedDays ?? 60) * 86_400_000;
    return rows
      .filter((r) => !["done", "rejected", "cancelled"].includes(r.r.status) || r.r.updatedAt.getTime() >= since)
      .map((r) => ({ ...r.r, typeName: r.typeName, route: r.route as RequestRoute, name: fullName(r), employeeNo: r.employeeNo }));
  });
}

/** Number of requests waiting for HR (new, to check, to sign) – for the dashboard. */
export async function requestCounts(companyId: string) {
  return withContext({ companyId }, async (tx) => {
    const rows = await tx.select({ status: documentRequest.status }).from(documentRequest).where(inArray(documentRequest.status, ["new", "at_provider", "to_check", "to_sign"]));
    const by = (s: string) => rows.filter((r) => r.status === s).length;
    return { new: by("new"), atProvider: by("at_provider"), toCheck: by("to_check"), toSign: by("to_sign") };
  });
}

/** One request with its history (HR, or the provider for outsourcing requests). */
export async function requestDetail(actor: RequestActorCtx, id: string) {
  if (actor.role === "employee") throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const row = await loadRequest(tx, id);
    if (!row) return null;
    if (actor.role === "provider" && (row.type.route !== "outsourcing" || row.r.status === "new" || row.r.status === "cancelled")) return null;
    const events = await tx.select().from(documentRequestEvent).where(eq(documentRequestEvent.requestId, id)).orderBy(asc(documentRequestEvent.createdAt));
    const generated =
      actor.role === "hr"
        ? await tx
            .select({ id: generatedDocument.id, title: generatedDocument.title, status: generatedDocument.status, createdAt: generatedDocument.createdAt })
            .from(generatedDocument)
            .where(and(eq(generatedDocument.sourceKind, "document_request"), eq(generatedDocument.sourceId, id)))
            .orderBy(desc(generatedDocument.createdAt))
        : [];
    const reg = actor.role === "hr" ? await ensureRegister(tx, actor.companyId, "certificates") : null;
    const [{ last }] = reg ? await tx.select({ last: max(registerEntry.number) }).from(registerEntry).where(eq(registerEntry.registerId, reg.id)) : [{ last: null }];
    const nextNumber = reg ? Math.max((last ?? 0) + 1, reg.startNumber) : null;
    return {
      ...row.r,
      typeName: row.type.name,
      route: row.type.route as RequestRoute,
      templateCode: row.type.templateCode,
      name: fullName(row),
      cnp: row.cnp,
      employeeNo: row.employeeNo,
      jobTitle: row.jobTitle,
      events,
      generated,
      nextNumber,
    };
  });
}

export async function validateRequest(actor: RequestActorCtx, id: string) {
  if (actor.role !== "hr") throw new AccessError();
  return withContext({ companyId: actor.companyId }, (tx) => move(tx, actor, id, "validate"));
}

export async function rejectRequest(actor: RequestActorCtx, id: string, reason: string) {
  if (actor.role !== "hr") throw new AccessError();
  const text = reason.trim().slice(0, 1000);
  if (!text) return { ok: false as const, message: "Scrieți motivul respingerii (îl vede angajatul)." };
  return withContext({ companyId: actor.companyId }, (tx) => move(tx, actor, id, "reject", { message: text }));
}

/** HR sends the provider's document back with an explanation. */
export async function returnToProvider(actor: RequestActorCtx, id: string, message: string) {
  if (actor.role !== "hr") throw new AccessError();
  const text = message.trim().slice(0, 1000);
  if (!text) return { ok: false as const, message: "Scrieți ce trebuie corectat." };
  return withContext({ companyId: actor.companyId }, (tx) => move(tx, actor, id, "return", { message: text }));
}

export async function acceptProviderDocument(actor: RequestActorCtx, id: string) {
  if (actor.role !== "hr") throw new AccessError();
  return withContext({ companyId: actor.companyId }, (tx) => move(tx, actor, id, "accept"));
}

export async function addRequestMessage(actor: RequestActorCtx, id: string, body: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (actor.role === "employee") throw new AccessError();
  const text = body.trim().slice(0, 2000);
  if (!text) return { ok: false, message: "Scrieți mesajul." };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const row = await loadRequest(tx, id);
    if (!row || (actor.role === "provider" && row.type.route !== "outsourcing")) return { ok: false, message: "Solicitarea nu există." };
    await tx.insert(documentRequestEvent).values({ companyId: actor.companyId, requestId: id, action: "message", message: text, byName: actor.audit.name, byRole: roleLabel(actor.role) });
    return { ok: true };
  });
}

// ---------------------------------------------------------------- provider

/** The provider's tab (SPEC §6.13): outsourcing requests of the client, once HR validated them. */
export async function providerRequests(actor: RequestActorCtx) {
  if (actor.role !== "provider") throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const rows = await tx
      .select({ r: documentRequest, typeName: documentRequestType.name, lastName: person.lastName, firstName: person.firstName, employeeNo: contract.employeeNo })
      .from(documentRequest)
      .innerJoin(documentRequestType, eq(documentRequestType.id, documentRequest.typeId))
      .innerJoin(person, eq(person.id, documentRequest.personId))
      .innerJoin(contract, eq(contract.id, documentRequest.contractId))
      .where(and(eq(documentRequestType.route, "outsourcing"), inArray(documentRequest.status, ["at_provider", "to_check", "to_sign", "done", "rejected"])))
      .orderBy(asc(documentRequest.createdAt));
    return rows.map((r) => ({ ...r.r, typeName: r.typeName, name: fullName(r), employeeNo: r.employeeNo }));
  });
}

/** The provider uploads the document it prepared; HR checks it next. */
export async function providerUpload(actor: RequestActorCtx, id: string, file: File | null): Promise<{ ok: true } | { ok: false; message: string }> {
  if (actor.role !== "provider") throw new AccessError();
  if (!file || file.size === 0) return { ok: false, message: "Alegeți fișierul." };
  if (file.size > MAX_FILE_BYTES) return { ok: false, message: "Fișierul depășește 10 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffType(bytes);
  if (!type) return { ok: false, message: "Se acceptă PDF, Word, JPG sau PNG." };
  const key = await writePrivateFile(bytes);
  const old = await withContext({ companyId: actor.companyId }, async (tx) => (await loadRequest(tx, id))?.r.providerFileKey ?? null);
  const res = await withContext({ companyId: actor.companyId }, (tx) => move(tx, actor, id, "provider_upload", { set: { providerFileKey: key, providerFileName: file.name.slice(0, 200) }, message: `Document încărcat: ${file.name}` }));
  if (!res.ok) {
    await removePrivateFile(key);
    return res;
  }
  if (old) await removePrivateFile(old);
  return { ok: true };
}

/** The provider's draft, for HR (and the provider itself). */
export async function providerFileOf(actor: RequestActorCtx, id: string) {
  if (actor.role === "employee") throw new AccessError();
  const row = await withContext({ companyId: actor.companyId }, (tx) => loadRequest(tx, id));
  if (!row?.r.providerFileKey || (actor.role === "provider" && row.type.route !== "outsourcing")) return null;
  return { fileName: row.r.providerFileName ?? "document", bytes: await readPrivateFile(row.r.providerFileKey) };
}

// ---------------------------------------------------------------- final step

/**
 * HR registers the certificate, signs, stamps, scans and uploads it (SPEC §6.13).
 * HR-only route with a document generated from the template: the scan becomes
 * that document's signed copy. Otherwise a register entry is written here and
 * the scan is filed under "Adeverințe". Either way the employee sees it.
 */
export async function finalizeRequest(actor: RequestActorCtx, id: string, input: { file: File | null; registerNumber: string; confirmDuplicate: boolean }): Promise<Result> {
  if (actor.role !== "hr") throw new AccessError();
  const pre = await withContext({ companyId: actor.companyId }, async (tx) => {
    const row = await loadRequest(tx, id);
    if (!row) return null;
    const [gen] = await tx
      .select()
      .from(generatedDocument)
      .where(and(eq(generatedDocument.sourceKind, "document_request"), eq(generatedDocument.sourceId, id)))
      .orderBy(desc(generatedDocument.createdAt))
      .limit(1);
    const [entry] = gen ? await tx.select().from(registerEntry).where(eq(registerEntry.generatedDocumentId, gen.id)) : [];
    return { row, gen: gen ?? null, entry: entry ?? null };
  });
  if (!pre) return { ok: false, fieldErrors: {}, message: "Solicitarea nu există." };
  if (pre.row.r.status !== "to_sign") return { ok: false, fieldErrors: {}, message: "Solicitarea nu este în etapa de înregistrare și semnare." };
  if (!input.file || input.file.size === 0) return { ok: false, fieldErrors: { file: ["Încărcați documentul semnat și scanat."] } };

  let number: number | null = pre.entry?.number ?? null;
  if (number === null) {
    const n = Number(input.registerNumber);
    if (!Number.isInteger(n) || n < 1) return { ok: false, fieldErrors: { registerNumber: ["Introduceți numărul din registrul de adeverințe."] } };
    const dup = await withContext({ companyId: actor.companyId }, async (tx) => {
      const reg = await ensureRegister(tx, actor.companyId, "certificates");
      const [d] = await tx.select({ id: registerEntry.id }).from(registerEntry).where(and(eq(registerEntry.registerId, reg.id), eq(registerEntry.number, n)));
      return Boolean(d);
    });
    if (dup && !input.confirmDuplicate) return { ok: false, fieldErrors: { registerNumber: ["Număr deja folosit. Bifați confirmarea dacă este corect."] }, message: `Numărul ${n} există deja în registrul de adeverințe.` };
    number = n;
  }

  let documentId: string;
  if (pre.gen && pre.gen.status !== "signed") {
    const signed = await attachSignedCopy(actor.audit, actor.companyId, pre.gen.id, input.file);
    if (!signed.ok) return { ok: false, fieldErrors: signed.fieldErrors };
    documentId = (await withContext({ companyId: actor.companyId }, async (tx) => (await tx.select({ d: generatedDocument.signedDocumentId }).from(generatedDocument).where(eq(generatedDocument.id, pre.gen!.id)))[0].d))!;
  } else {
    const categoryId = await withContext({ companyId: actor.companyId }, async (tx) => {
      await ensureDocumentCategories(tx, actor.companyId);
      const cats = await tx.select().from(documentCategory);
      return (cats.find((c) => c.name === "Adeverințe") ?? cats.find((c) => c.name === "Altele") ?? cats[0]).id;
    });
    const up = await uploadDocument(actor.audit, actor.companyId, pre.row.r.personId, { file: input.file, categoryId, title: `${pre.row.type.name} nr. ${number} (semnat)`, expiresOn: "" });
    if (!up.ok) return { ok: false, fieldErrors: up.fieldErrors };
    documentId = up.documentId;
  }

  const today = todayIso();
  return withContext({ companyId: actor.companyId }, async (tx): Promise<Result> => {
    if (!pre.entry) {
      const reg = await ensureRegister(tx, actor.companyId, "certificates");
      await tx.insert(registerEntry).values({
        companyId: actor.companyId,
        registerId: reg.id,
        number: number!,
        entryDate: today,
        subject: pre.row.type.name,
        counterpart: fullName(pre.row),
        personId: pre.row.r.personId,
        generatedDocumentId: pre.gen?.id ?? null,
        createdById: actor.audit.userId,
        createdByName: actor.audit.name,
      });
    }
    const res = await move(tx, actor, id, "finalize", { set: { finalDocumentId: documentId, registerNo: String(number), registerDate: pre.entry?.entryDate ?? today }, message: `Înregistrată cu nr. ${number}` });
    return res.ok ? { ok: true } : { ok: false, fieldErrors: {}, message: res.message };
  });
}

/** Final documents of the employee's requests (for "Documente"). */
export async function myRequestDocuments(companyId: string, personId: string) {
  return withContext({ companyId }, (tx) =>
    tx
      .select({ id: documentRequest.id, title: documentRequestType.name, registerNo: documentRequest.registerNo, updatedAt: documentRequest.updatedAt, documentId: documentRequest.finalDocumentId, fileName: employeeDocument.fileName })
      .from(documentRequest)
      .innerJoin(documentRequestType, eq(documentRequestType.id, documentRequest.typeId))
      .innerJoin(employeeDocument, eq(employeeDocument.id, documentRequest.finalDocumentId))
      .where(and(eq(documentRequest.personId, personId), eq(documentRequest.status, "done")))
      .orderBy(desc(documentRequest.updatedAt)),
  );
}


