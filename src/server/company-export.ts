import "server-only";
import PizZip from "pizzip";
import { asc, eq } from "drizzle-orm";
import { withContext } from "@/db/context";
import { company, contract, documentCategory, employeeDocument, person } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { formatRo, type IsoDate } from "@/lib/dates";
import { fullName } from "@/lib/personnel-labels";
import { readPrivateFile } from "./documents";
import { buildWorkbook } from "./import-excel";
import { AccessError, type LeaveActor } from "./leave";
import { todayIso } from "./personnel";
import { exportReport } from "./reports";

/** File and folder names without diacritics or characters some systems refuse. */
export function safeName(s: string, max = 80): string {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9._ -]+/g, "_")
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^[_.]+|_+$/g, "")
      .slice(0, max) || "fisier"
  );
}

/** Adds "_2", "_3" … before the extension when a name is already used in the folder. */
function unique(used: Set<string>, name: string) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let i = 2; ; i++) {
    const n = `${base}_${i}${ext}`;
    if (!used.has(n)) {
      used.add(n);
      return n;
    }
  }
}

/**
 * Full company export (SPEC §6.21): a ZIP with the Excel in the import
 * structure (§6.1), the acknowledgement confirmations, and every document of
 * the employee files, one folder per person. Built in memory (de confirmat:
 * enough for small and medium companies). HR only; recorded in the audit log.
 */
export async function exportCompany(actor: LeaveActor, today: IsoDate = todayIso()) {
  if (!actor.isHr) throw new AccessError();
  const zip = new PizZip();
  const { companyName, people, docs } = await withContext({ companyId: actor.companyId }, async (tx) => {
    const [co] = await tx.select({ name: company.name }).from(company).where(eq(company.id, actor.companyId));
    const people = await tx.select({ id: person.id, lastName: person.lastName, firstName: person.firstName }).from(person).orderBy(asc(person.lastName), asc(person.firstName));
    const nos = await tx.select({ personId: contract.personId, employeeNo: contract.employeeNo }).from(contract).orderBy(asc(contract.startDate));
    const docs = await tx
      .select({ personId: employeeDocument.personId, title: employeeDocument.title, fileName: employeeDocument.fileName, storageKey: employeeDocument.storageKey, category: documentCategory.name, createdAt: employeeDocument.createdAt })
      .from(employeeDocument)
      .innerJoin(documentCategory, eq(documentCategory.id, employeeDocument.categoryId))
      .orderBy(asc(employeeDocument.createdAt));
    return { companyName: co?.name ?? "", people: people.map((p) => ({ ...p, employeeNos: nos.filter((n) => n.personId === p.id).map((n) => n.employeeNo) })), docs };
  });

  zip.file("Angajati_structura_import.xlsx", new Uint8Array(await buildWorkbook(actor.companyId, { withData: true })));
  const acks = await exportReport(actor, "acknowledgements", {}, today);
  zip.file("Confirmari_luat_la_cunostinta.xlsx", new Uint8Array(acks.bytes));

  const folders = new Set<string>();
  const folderOf = new Map<string, string>();
  for (const p of people) folderOf.set(p.id, unique(folders, safeName(`${fullName(p)}${p.employeeNos.length ? `_${p.employeeNos.join("-")}` : ""}`)));
  const usedIn = new Map<string, Set<string>>();
  const missing: string[] = [];
  let fileCount = 0;
  for (const d of docs) {
    const folder = folderOf.get(d.personId);
    if (!folder) continue;
    const used = usedIn.get(folder) ?? new Set<string>();
    usedIn.set(folder, used);
    const ext = d.fileName.includes(".") ? d.fileName.slice(d.fileName.lastIndexOf(".")).toLowerCase() : "";
    const name = unique(used, `${safeName(d.category, 40)}/${safeName(d.title, 60)}${ext}`);
    try {
      zip.file(`Documente/${folder}/${name}`, new Uint8Array(await readPrivateFile(d.storageKey)));
      fileCount++;
    } catch {
      missing.push(`${folder}/${name}`);
    }
  }

  zip.file(
    "CITESTE-MA.txt",
    [
      `Export complet - ${companyName}`,
      `Generat la ${formatRo(today)} de ${actor.audit.name}.`,
      "",
      "Angajati_structura_import.xlsx - persoanele, contractele, persoanele în întreținere și evenimentele, în aceeași structură ca fișierul de import (se poate reimporta).",
      "Confirmari_luat_la_cunostinta.xlsx - cine a confirmat documentele de luat la cunoștință.",
      `Documente/ - ${fileCount} documente din dosarele angajaților, câte un folder pe persoană, pe categorii.`,
      ...(missing.length ? ["", `Fișiere care nu au putut fi citite din stocare (${missing.length}):`, ...missing] : []),
      "",
      "Atenție: arhiva conține date personale (inclusiv CNP-uri și salarii). Păstrați-o în siguranță și ștergeți-o când nu mai este necesară.",
    ].join("\r\n"),
  );

  await withContext({ companyId: actor.companyId }, (tx) =>
    recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "company.exported", entityType: "company", entityId: actor.companyId, summary: `${people.length} persoane, ${fileCount} documente` }),
  );
  const bytes = zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
  return { bytes, fileName: `Export_${safeName(companyName, 40)}_${today}.zip`, people: people.length, files: fileCount, missing: missing.length };
}
