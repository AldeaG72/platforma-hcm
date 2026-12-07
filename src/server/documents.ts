import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { withContext } from "@/db/context";
import { documentCategory, employeeDocument, person } from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { fullName } from "@/lib/personnel-labels";
import { dateField } from "./personnel-input";

// Employee file (SPEC §6.6). Files live in private storage outside the web
// root, under random names. They are only served through
// /api/files/[id], which needs a signed, short-lived link AND a signed-in HR
// user of the same company (SPEC §15.4: "fișiere private cu URL-uri semnate").

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const ALLOWED_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
const LINK_TTL_SECONDS = 5 * 60;

export const storageDir = () => path.resolve(process.env.STORAGE_DIR || "./storage");
const filePath = (key: string) => {
  if (!/^[0-9a-f-]{36}$/.test(key)) throw new Error("Invalid storage key");
  return path.join(storageDir(), key.slice(0, 2), key);
};

/** Checks the real file type from its first bytes, not only the browser's claim. */
export function sniffType(bytes: Uint8Array): string | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46)) return "application/pdf";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0x50, 0x4b, 0x03, 0x04)) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return null;
}

export type UploadResult = { ok: true; documentId: string } | { ok: false; fieldErrors: Record<string, string[]> };

/** Writes bytes to private storage under a new random key. */
export async function writePrivateFile(bytes: Uint8Array): Promise<string> {
  const key = randomUUID();
  const target = filePath(key);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes, { mode: 0o600 });
  return key;
}

export const readPrivateFile = (key: string) => readFile(filePath(key));
export const removePrivateFile = (key: string) => rm(filePath(key), { force: true });

export async function uploadDocument(
  actor: AuditActor,
  companyId: string,
  personId: string,
  input: { file: File | null; categoryId: string; title: string; expiresOn: string },
): Promise<UploadResult> {
  const errors: Record<string, string[]> = {};
  if (!input.file || input.file.size === 0) errors.file = ["Alegeți un fișier."];
  else if (input.file.size > MAX_FILE_BYTES) errors.file = ["Fișierul depășește 10 MB."];
  if (!input.categoryId) errors.categoryId = ["Alegeți categoria."];
  if (input.expiresOn && !dateField().safeParse(input.expiresOn).success) errors.expiresOn = ["Dată invalidă."];
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };

  const file = input.file!;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffType(bytes);
  if (!type) return { ok: false, fieldErrors: { file: ["Sunt acceptate doar fișiere PDF, JPG, PNG sau DOCX."] } };

  const key = await writePrivateFile(bytes);
  let documentId = "";
  try {
    documentId = await withContext({ companyId }, async (tx) => {
      const [p] = await tx.select().from(person).where(eq(person.id, personId));
      const [cat] = await tx.select().from(documentCategory).where(eq(documentCategory.id, input.categoryId));
      if (!p || !cat) throw new Error("not found");
      const fileName = path.basename(file.name).replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 150) || `document.${ALLOWED_TYPES[type]}`;
      const [row] = await tx
        .insert(employeeDocument)
        .values({
          companyId,
          personId,
          categoryId: cat.id,
          title: input.title.trim().slice(0, 200) || cat.name,
          fileName,
          storageKey: key,
          mimeType: type,
          sizeBytes: bytes.length,
          expiresOn: input.expiresOn || null,
          uploadedByUserId: actor.userId,
          uploadedByName: actor.name,
        })
        .returning({ id: employeeDocument.id });
      await recordAudit(tx, actor, {
        companyId,
        action: "document.uploaded",
        entityType: "employee_document",
        entityId: row.id,
        summary: `${fullName(p)} – ${cat.name}: ${fileName}`,
      });
      return row.id;
    });
  } catch (err) {
    await removePrivateFile(key);
    if ((err as Error).message === "not found") return { ok: false, fieldErrors: { categoryId: ["Categoria nu există."] } };
    throw err;
  }
  return { ok: true, documentId };
}

export async function deleteDocument(actor: AuditActor, companyId: string, documentId: string) {
  const key = await withContext({ companyId }, async (tx) => {
    const [d] = await tx.select().from(employeeDocument).where(eq(employeeDocument.id, documentId));
    if (!d) return null;
    await tx.delete(employeeDocument).where(eq(employeeDocument.id, documentId));
    await recordAudit(tx, actor, { companyId, action: "document.deleted", entityType: "employee_document", entityId: d.id, summary: d.fileName });
    return d.storageKey;
  });
  if (key) await rm(filePath(key), { force: true });
}

// ---------------- signed links ----------------

const secret = () => {
  const s = process.env.BETTER_AUTH_SECRET;
  if (!s) throw new Error("BETTER_AUTH_SECRET is not set");
  return s;
};
const sign = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");

/** Link valid for 5 minutes, for this user only. */
export function signedFileUrl(documentId: string, userId: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + LINK_TTL_SECONDS;
  return `/api/files/${documentId}?exp=${exp}&sig=${sign(`${documentId}.${userId}.${exp}`)}`;
}

export function verifyFileSignature(documentId: string, userId: string, exp: string | null, sig: string | null, now = Date.now()): boolean {
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) * 1000 < now) return false;
  const expected = Buffer.from(sign(`${documentId}.${userId}.${exp}`));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Reads a document of the given company (RLS applies) – null if it is not visible. */
export async function readDocument(companyId: string, documentId: string) {
  const doc = await withContext({ companyId }, async (tx) => {
    const [d] = await tx.select().from(employeeDocument).where(and(eq(employeeDocument.id, documentId), eq(employeeDocument.companyId, companyId)));
    return d ?? null;
  });
  if (!doc) return null;
  return { doc, bytes: await readFile(filePath(doc.storageKey)) };
}
