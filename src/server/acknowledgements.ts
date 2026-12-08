import "server-only";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { withContext, type Tx } from "@/db/context";
import { ackDocument, ackDocumentVersion, ackReading, acknowledgement, contract, department, person } from "@/db/schema";
import {
  ACK_KIND_LABELS,
  ackApplies,
  ackReadiness,
  ackStatusOf,
  beatSeconds,
  MAX_PAGES,
  mergePages,
  type AckKind,
  type AckPersonStatus,
} from "@/lib/acknowledgements";
import { recordAudit } from "@/lib/audit";
import { fullName } from "@/lib/personnel-labels";
import { MAX_FILE_BYTES, readPrivateFile, sniffType, writePrivateFile } from "./documents";
import { officeToPdf } from "./hr-documents";
import { AccessError, type LeaveActor } from "./leave";
import { errorsOf, type Result } from "./personnel";

// Documents to acknowledge (SPEC §6.8). HR publishes a PDF (or a Word file,
// converted); its pages are rendered as images, which the employee scrolls
// through. Reading time is counted on the server from heartbeats, so the
// 30-second minimum cannot be skipped from the browser.

const exec = promisify(execFile);

// ---------------------------------------------------------------- pages

/** Renders the pages of a PDF as PNG images (poppler's pdftoppm). */
export async function renderPdfPages(pdf: Buffer): Promise<Buffer[] | null> {
  const bin = process.env.PDFTOPPM_PATH || "pdftoppm";
  const dir = await mkdtemp(path.join(os.tmpdir(), "hcm-ack-"));
  try {
    const src = path.join(dir, "document.pdf");
    await writeFile(src, pdf, { mode: 0o600 });
    await exec(bin, ["-r", "96", "-png", "-l", String(MAX_PAGES + 1), src, path.join(dir, "page")], { timeout: 120_000 });
    const files = (await readdir(dir)).filter((f) => f.startsWith("page") && f.endsWith(".png")).sort((a, b) => Number(a.match(/(\d+)\.png$/)![1]) - Number(b.match(/(\d+)\.png$/)![1]));
    return Promise.all(files.map((f) => readFile(path.join(dir, f))));
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type Prepared = { ok: true; pdf: Buffer; pages: Buffer[]; fileName: string } | { ok: false; message: string };

async function prepareFile(file: File | null): Promise<Prepared> {
  if (!file || file.size === 0) return { ok: false, message: "Alegeți fișierul documentului (PDF sau Word)." };
  if (file.size > MAX_FILE_BYTES) return { ok: false, message: "Fișierul depășește 10 MB." };
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = sniffType(bytes);
  let pdf: Buffer | null = null;
  if (type === "application/pdf") pdf = bytes;
  else if (type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && file.name.toLowerCase().endsWith(".docx")) {
    pdf = await officeToPdf(bytes, "docx");
    if (!pdf) return { ok: false, message: "Documentul Word nu a putut fi convertit în PDF pe server. Încărcați un PDF." };
  } else return { ok: false, message: "Se acceptă doar PDF sau Word (.docx)." };
  const pages = await renderPdfPages(pdf);
  if (!pages || pages.length === 0) return { ok: false, message: "Paginile PDF-ului nu au putut fi citite. Verificați fișierul." };
  if (pages.length > MAX_PAGES) return { ok: false, message: `Documentul are peste ${MAX_PAGES} de pagini. Împărțiți-l în mai multe documente.` };
  return { ok: true, pdf, pages, fileName: file.name.slice(0, 200) };
}

async function storeVersion(prepared: Extract<Prepared, { ok: true }>) {
  const storageKey = await writePrivateFile(prepared.pdf);
  const pageKeys: string[] = [];
  for (const p of prepared.pages) pageKeys.push(await writePrivateFile(p));
  return { storageKey, pageKeys };
}

// ---------------------------------------------------------------- who it applies to

/** Active employees (with at least one contract not terminated) and the departments of their contracts. */
async function activePeople(tx: Tx) {
  const rows = await tx
    .select({ personId: person.id, lastName: person.lastName, firstName: person.firstName, departmentId: contract.departmentId, departmentName: department.name, employeeNo: contract.employeeNo })
    .from(contract)
    .innerJoin(person, eq(person.id, contract.personId))
    .leftJoin(department, eq(department.id, contract.departmentId))
    .where(ne(contract.status, "terminated"))
    .orderBy(asc(person.lastName), asc(person.firstName));
  const map = new Map<string, { personId: string; name: string; departments: (string | null)[]; departmentNames: string[]; employeeNos: string[] }>();
  for (const r of rows) {
    const p = map.get(r.personId) ?? { personId: r.personId, name: fullName(r), departments: [], departmentNames: [], employeeNos: [] };
    p.departments.push(r.departmentId);
    if (r.departmentName && !p.departmentNames.includes(r.departmentName)) p.departmentNames.push(r.departmentName);
    p.employeeNos.push(r.employeeNo);
    map.set(r.personId, p);
  }
  return [...map.values()];
}

// ---------------------------------------------------------------- HR

function hrOnly(actor: LeaveActor) {
  if (!actor.isHr) throw new AccessError();
}

/** Documents with the confirmation count of their current version. */
export async function listAckDocuments(actor: LeaveActor) {
  hrOnly(actor);
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const docs = await tx.select().from(ackDocument).orderBy(desc(ackDocument.isActive), asc(ackDocument.title));
    const people = await activePeople(tx);
    const acks = docs.length ? await tx.select({ documentId: acknowledgement.documentId, personId: acknowledgement.personId, version: acknowledgement.version }).from(acknowledgement) : [];
    return docs.map((d) => {
      const targets = people.filter((p) => ackApplies(d.departmentIds, p.departments));
      const confirmed = targets.filter((p) => acks.some((a) => a.documentId === d.id && a.personId === p.personId && a.version === d.currentVersion)).length;
      return { ...d, kindLabel: ACK_KIND_LABELS[d.kind as AckKind], targets: targets.length, confirmed };
    });
  });
}

const docInput = z.object({
  title: z.string().trim().min(3, "Completați titlul.").max(200),
  kind: z.enum(["ssm", "internal_rules", "policy", "other"], { message: "Alegeți tipul." }),
  description: z.string().trim().max(1000).optional(),
});

/** New document with its first version. */
export async function createAckDocument(actor: LeaveActor, raw: Record<string, unknown>, departmentIds: string[], file: File | null): Promise<Result<{ id: string }>> {
  hrOnly(actor);
  const p = docInput.safeParse(raw);
  if (!p.success) return { ok: false, fieldErrors: errorsOf(p.error) };
  const prepared = await prepareFile(file);
  if (!prepared.ok) return { ok: false, fieldErrors: { file: [prepared.message] } };
  const stored = await storeVersion(prepared);
  return withContext({ companyId: actor.companyId }, async (tx): Promise<Result<{ id: string }>> => {
    const valid = departmentIds.length ? (await tx.select({ id: department.id }).from(department).where(inArray(department.id, departmentIds))).map((d) => d.id) : [];
    const [doc] = await tx
      .insert(ackDocument)
      .values({ companyId: actor.companyId, title: p.data.title, kind: p.data.kind, description: p.data.description || null, departmentIds: valid.length ? valid : null, currentVersion: 1 })
      .returning();
    await tx.insert(ackDocumentVersion).values({ companyId: actor.companyId, documentId: doc.id, version: 1, fileName: prepared.fileName, ...stored, publishedByName: actor.audit.name });
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "ack_document.created",
      entityType: "ack_document",
      entityId: doc.id,
      summary: `Document de luat la cunoștință: ${doc.title} (v1, ${prepared.pages.length} pagini)`,
    });
    return { ok: true, id: doc.id };
  });
}

/** A new version: every employee it applies to must confirm again (SPEC §6.8). */
export async function publishAckVersion(actor: LeaveActor, documentId: string, file: File | null, note: string): Promise<{ ok: true; version: number } | { ok: false; message: string }> {
  hrOnly(actor);
  const [doc] = await withContext({ companyId: actor.companyId }, (tx) => tx.select().from(ackDocument).where(eq(ackDocument.id, documentId)));
  if (!doc) return { ok: false, message: "Documentul nu există." };
  const prepared = await prepareFile(file);
  if (!prepared.ok) return prepared;
  const stored = await storeVersion(prepared);
  const version = doc.currentVersion + 1;
  await withContext({ companyId: actor.companyId }, async (tx) => {
    await tx.insert(ackDocumentVersion).values({ companyId: actor.companyId, documentId, version, fileName: prepared.fileName, ...stored, note: note.trim().slice(0, 500) || null, publishedByName: actor.audit.name });
    await tx.update(ackDocument).set({ currentVersion: version, isActive: true }).where(eq(ackDocument.id, documentId));
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "ack_document.version",
      entityType: "ack_document",
      entityId: documentId,
      summary: `${doc.title}: versiunea ${version} publicată (${prepared.pages.length} pagini); se cere o nouă confirmare`,
    });
  });
  return { ok: true, version };
}

export async function setAckDocumentActive(actor: LeaveActor, documentId: string, isActive: boolean) {
  hrOnly(actor);
  await withContext({ companyId: actor.companyId }, async (tx) => {
    const [doc] = await tx.update(ackDocument).set({ isActive }).where(eq(ackDocument.id, documentId)).returning();
    if (doc) await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "ack_document.active", entityType: "ack_document", entityId: documentId, summary: `${doc.title}: ${isActive ? "reactivat" : "retras"}` });
  });
}

/** Who confirmed and who did not (SPEC §6.8 "HR vede cine a confirmat și cine nu"). */
export async function ackDocumentDetail(actor: LeaveActor, documentId: string) {
  hrOnly(actor);
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [doc] = await tx.select().from(ackDocument).where(eq(ackDocument.id, documentId));
    if (!doc) return null;
    const versions = await tx.select().from(ackDocumentVersion).where(eq(ackDocumentVersion.documentId, documentId)).orderBy(desc(ackDocumentVersion.version));
    const acks = await tx.select().from(acknowledgement).where(eq(acknowledgement.documentId, documentId)).orderBy(desc(acknowledgement.acknowledgedAt));
    const people = (await activePeople(tx)).filter((p) => ackApplies(doc.departmentIds, p.departments));
    const rows = people.map((p) => {
      const mine = acks.filter((a) => a.personId === p.personId);
      const status: AckPersonStatus = ackStatusOf(doc.currentVersion, mine.map((a) => a.version));
      const last = mine[0] ?? null;
      return { ...p, status, last };
    });
    const depts = doc.departmentIds?.length ? await tx.select({ id: department.id, name: department.name }).from(department).where(inArray(department.id, doc.departmentIds)) : [];
    return { ...doc, kindLabel: ACK_KIND_LABELS[doc.kind as AckKind], versions, rows, departments: depts, pageCount: versions[0]?.pageKeys.length ?? 0 };
  });
}

// ---------------------------------------------------------------- employee

async function targetsFor(tx: Tx, personId: string) {
  const deps = await tx.select({ departmentId: contract.departmentId }).from(contract).where(and(eq(contract.personId, personId), ne(contract.status, "terminated")));
  if (!deps.length) return [];
  const docs = await tx.select().from(ackDocument).where(and(eq(ackDocument.isActive, true), ne(ackDocument.currentVersion, 0))).orderBy(asc(ackDocument.title));
  return docs.filter((d) => ackApplies(d.departmentIds, deps.map((x) => x.departmentId)));
}

/** The employee's documents to acknowledge, with their status. */
export async function myAckDocuments(actor: LeaveActor) {
  if (!actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const docs = await targetsFor(tx, actor.personId!);
    const acks = docs.length ? await tx.select().from(acknowledgement).where(and(eq(acknowledgement.personId, actor.personId!), inArray(acknowledgement.documentId, docs.map((d) => d.id)))) : [];
    return docs.map((d) => {
      const mine = acks.filter((a) => a.documentId === d.id).sort((a, b) => b.version - a.version);
      return { ...d, kindLabel: ACK_KIND_LABELS[d.kind as AckKind], status: ackStatusOf(d.currentVersion, mine.map((a) => a.version)), confirmedAt: mine.find((a) => a.version === d.currentVersion)?.acknowledgedAt ?? null };
    });
  });
}

/** Opens the current version for reading; the reading progress starts (or continues) here. */
export async function openAckDocument(actor: LeaveActor, documentId: string) {
  if (!actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const doc = (await targetsFor(tx, actor.personId!)).find((d) => d.id === documentId);
    if (!doc) return null;
    const [ver] = await tx.select().from(ackDocumentVersion).where(and(eq(ackDocumentVersion.documentId, documentId), eq(ackDocumentVersion.version, doc.currentVersion)));
    const [done] = await tx.select().from(acknowledgement).where(and(eq(acknowledgement.versionId, ver.id), eq(acknowledgement.personId, actor.personId!)));
    await tx.insert(ackReading).values({ companyId: actor.companyId, versionId: ver.id, personId: actor.personId! }).onConflictDoNothing();
    const [reading] = await tx.select().from(ackReading).where(and(eq(ackReading.versionId, ver.id), eq(ackReading.personId, actor.personId!)));
    const state = { pagesSeen: reading.pagesSeen, secondsSpent: reading.secondsSpent, pageCount: ver.pageKeys.length };
    return {
      document: { id: doc.id, title: doc.title, kindLabel: ACK_KIND_LABELS[doc.kind as AckKind], description: doc.description },
      version: { id: ver.id, version: ver.version, pageCount: ver.pageKeys.length, note: ver.note, publishedAt: ver.publishedAt },
      acknowledgedAt: done?.acknowledgedAt ?? null,
      reading: { ...state, ...ackReadiness(state) },
    };
  });
}

async function currentReading(tx: Tx, actor: LeaveActor, versionId: string) {
  const [ver] = await tx.select().from(ackDocumentVersion).where(eq(ackDocumentVersion.id, versionId));
  if (!ver) return null;
  const doc = (await targetsFor(tx, actor.personId!)).find((d) => d.id === ver.documentId);
  if (!doc || doc.currentVersion !== ver.version) return null;
  const [reading] = await tx.select().from(ackReading).where(and(eq(ackReading.versionId, versionId), eq(ackReading.personId, actor.personId!)));
  return reading ? { ver, doc, reading } : null;
}

/** Heartbeat from the reading screen: pages now on screen; the server adds the elapsed time (capped). */
export async function ackHeartbeat(actor: LeaveActor, versionId: string, pages: unknown, now = new Date()) {
  if (!actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const cur = await currentReading(tx, actor, versionId);
    if (!cur) return null;
    const pageCount = cur.ver.pageKeys.length;
    const pagesSeen = mergePages(cur.reading.pagesSeen, pages, pageCount);
    const secondsSpent = cur.reading.secondsSpent + beatSeconds(cur.reading.lastBeatAt, now);
    await tx.update(ackReading).set({ pagesSeen, secondsSpent, lastBeatAt: now }).where(eq(ackReading.id, cur.reading.id));
    const state = { pagesSeen, secondsSpent, pageCount };
    return { ...state, ...ackReadiness(state) };
  });
}

/** "Am luat la cunoștință": refused unless every page was seen and 30 seconds were spent (checked here). */
export async function acknowledge(actor: LeaveActor, versionId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!actor.personId) throw new AccessError();
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const cur = await currentReading(tx, actor, versionId);
    if (!cur) return { ok: false, message: "Documentul nu mai este disponibil sau a apărut o versiune nouă. Redeschideți-l." };
    const state = { pagesSeen: cur.reading.pagesSeen, secondsSpent: cur.reading.secondsSpent, pageCount: cur.ver.pageKeys.length };
    const r = ackReadiness(state);
    if (!r.ready) return { ok: false, message: `Încă nu puteți confirma: ${r.missing.join(", ")}.` };
    const inserted = await tx
      .insert(acknowledgement)
      .values({
        companyId: actor.companyId,
        documentId: cur.doc.id,
        versionId,
        version: cur.ver.version,
        personId: actor.personId!,
        secondsSpent: state.secondsSpent,
        pageCount: state.pageCount,
        ipAddress: actor.audit.ipAddress ?? null,
        userAgent: actor.audit.userAgent?.slice(0, 300) ?? null,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted.length)
      await recordAudit(tx, actor.audit, {
        companyId: actor.companyId,
        action: "ack_document.acknowledged",
        entityType: "ack_document",
        entityId: cur.doc.id,
        summary: `Luat la cunoștință: ${cur.doc.title} v${cur.ver.version} (${state.secondsSpent} s, ${state.pageCount} pagini)`,
      });
    return { ok: true };
  });
}

// ---------------------------------------------------------------- files

/** A page image: HR of the company, or an employee the document applies to (current version only). */
export async function ackPage(actor: LeaveActor, versionId: string, index: number): Promise<Buffer | null> {
  const key = await withContext({ companyId: actor.companyId }, async (tx) => {
    const [ver] = await tx.select().from(ackDocumentVersion).where(eq(ackDocumentVersion.id, versionId));
    if (!ver || !Number.isInteger(index) || index < 0 || index >= ver.pageKeys.length) return null;
    if (!actor.isHr) {
      if (!actor.personId) return null;
      const doc = (await targetsFor(tx, actor.personId)).find((d) => d.id === ver.documentId);
      if (!doc || doc.currentVersion !== ver.version) return null;
    }
    return ver.pageKeys[index];
  });
  return key ? readPrivateFile(key) : null;
}

/** The original PDF of a version (HR). */
export async function ackPdf(actor: LeaveActor, versionId: string) {
  hrOnly(actor);
  const [ver] = await withContext({ companyId: actor.companyId }, (tx) => tx.select().from(ackDocumentVersion).where(eq(ackDocumentVersion.id, versionId)));
  if (!ver) return null;
  return { fileName: ver.fileName.replace(/\.docx$/i, ".pdf"), bytes: await readPrivateFile(ver.storageKey) };
}

/** Rows for the confirmations report (SPEC §6.17) and the alerts: who has not confirmed the current version. */
export async function ackOverview(companyId: string) {
  return withContext({ companyId }, async (tx) => {
    const docs = await tx.select().from(ackDocument).where(and(eq(ackDocument.isActive, true), ne(ackDocument.currentVersion, 0)));
    if (!docs.length) return [];
    const people = await activePeople(tx);
    const acks = await tx.select().from(acknowledgement);
    return docs.flatMap((d) =>
      people
        .filter((p) => ackApplies(d.departmentIds, p.departments))
        .map((p) => {
          const mine = acks.filter((a) => a.documentId === d.id && a.personId === p.personId).sort((a, b) => b.version - a.version);
          const cur = mine.find((a) => a.version === d.currentVersion);
          return {
            documentId: d.id,
            title: d.title,
            kindLabel: ACK_KIND_LABELS[d.kind as AckKind],
            version: d.currentVersion,
            personId: p.personId,
            name: p.name,
            departments: p.departmentNames.join(", "),
            employeeNos: p.employeeNos.join(", "),
            status: ackStatusOf(d.currentVersion, mine.map((a) => a.version)),
            acknowledgedAt: cur?.acknowledgedAt ?? null,
            secondsSpent: cur?.secondsSpent ?? null,
          };
        }),
    );
  });
}


