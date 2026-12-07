"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formValues, type FormState } from "@/lib/form";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { deleteDocument, uploadDocument } from "@/server/documents";
import { cancelTermination, endSuspension, suspendContract, terminateContract, updateLiquidation } from "@/server/employment-events";
import { generateDocument, type GenerationSource } from "@/server/hr-documents";
import { applyImport, checkImport, discardImport, type ImportCheck } from "@/server/import-excel";
import { isRegisterKind } from "@/server/registers";
import {
  addContract,
  addDependent,
  cancelScheduledChange,
  changeContract,
  createEmployee,
  removeDependent,
  updatePerson,
} from "@/server/personnel";

const failed = (fieldErrors: Record<string, string[]>, formData: FormData, message?: string): FormState => ({
  ok: false,
  message: message ?? fieldErrors._form?.[0] ?? "Verificați câmpurile marcate.",
  fieldErrors,
  values: formValues(formData),
  nonce: Date.now(),
});

export async function createEmployeeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await createEmployee(await auditActor(viewer), viewer.companyId, Object.fromEntries(formData));
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath("/app/employees");
  redirect(`/app/employees/${result.personId}?created=1`);
}

export async function updatePersonAction(personId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await updatePerson(await auditActor(viewer), viewer.companyId, personId, Object.fromEntries(formData));
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath(`/app/employees/${personId}`);
  return { ok: true, nonce: Date.now(), message: "Datele personale au fost salvate." };
}

export async function addContractAction(personId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await addContract(await auditActor(viewer), viewer.companyId, personId, Object.fromEntries(formData));
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath(`/app/employees/${personId}`);
  redirect(`/app/employees/${personId}?tab=contract&c=${result.contractId}`);
}

export async function changeContractAction(personId: string, contractId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await changeContract(await auditActor(viewer), viewer.companyId, contractId, Object.fromEntries(formData));
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath(`/app/employees/${personId}`);
  const aa = result.addendumNo ? ` în baza actului adițional AA${result.addendumNo}` : "";
  const when = result.scheduled ? "a fost programată și se aplică automat la data aleasă" : "a fost aplicată";
  return {
    ok: true,
    nonce: Date.now(),
    message: `Modificarea (${result.changed} ${result.changed === 1 ? "câmp" : "câmpuri"})${aa} ${when}.${result.warning ? ` ${result.warning}` : ""}`,
  };
}

export async function cancelChangeAction(personId: string, changeId: string) {
  const viewer = await requireCompanyRole(["hr"]);
  await cancelScheduledChange(await auditActor(viewer), viewer.companyId, changeId);
  revalidatePath(`/app/employees/${personId}`);
}

export async function addDependentAction(personId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await addDependent(await auditActor(viewer), viewer.companyId, personId, Object.fromEntries(formData));
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath(`/app/employees/${personId}`);
  return { ok: true, nonce: Date.now(), message: "Persoana în întreținere a fost adăugată." };
}

export async function removeDependentAction(personId: string, dependentId: string) {
  const viewer = await requireCompanyRole(["hr"]);
  await removeDependent(await auditActor(viewer), viewer.companyId, dependentId);
  revalidatePath(`/app/employees/${personId}`);
}

export async function uploadDocumentAction(personId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const file = formData.get("file");
  const result = await uploadDocument(await auditActor(viewer), viewer.companyId, personId, {
    file: file instanceof File ? file : null,
    categoryId: String(formData.get("categoryId") ?? ""),
    title: String(formData.get("title") ?? ""),
    expiresOn: String(formData.get("expiresOn") ?? ""),
  });
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath(`/app/employees/${personId}`);
  return { ok: true, nonce: Date.now(), message: "Documentul a fost încărcat în dosar." };
}

export async function deleteDocumentAction(personId: string, documentId: string) {
  const viewer = await requireCompanyRole(["hr"]);
  await deleteDocument(await auditActor(viewer), viewer.companyId, documentId);
  revalidatePath(`/app/employees/${personId}`);
}

export type ImportState = { check?: ImportCheck; done?: string; error?: string };

export async function checkImportAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const viewer = await requireCompanyRole(["hr"]);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Alegeți fișierul Excel." };
  if (file.size > 10 * 1024 * 1024) return { error: "Fișierul depășește 10 MB." };
  const check = await checkImport(await auditActor(viewer), viewer.companyId, file.name, await file.arrayBuffer());
  return { check };
}

export async function applyImportAction(batchId: string): Promise<ImportState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await applyImport(await auditActor(viewer), viewer.companyId, batchId);
  if (!result.ok) return { error: result.message };
  revalidatePath("/app/employees");
  return { done: `Importul a fost salvat: ${result.summary}.` };
}

export async function discardImportAction(batchId: string) {
  const viewer = await requireCompanyRole(["hr"]);
  await discardImport(await auditActor(viewer), viewer.companyId, batchId);
}

// ---------------------------------------------------------------- stage 3: suspension, termination, documents

const contractPath = (personId: string, contractId: string) => `/app/employees/${personId}?tab=contract&c=${contractId}`;

export async function suspendContractAction(personId: string, contractId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await suspendContract(await auditActor(viewer), viewer.companyId, contractId, Object.fromEntries(formData));
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath(`/app/employees/${personId}`);
  redirect(`${contractPath(personId, contractId)}&suspended=1`);
}

export async function endSuspensionAction(personId: string, contractId: string, suspensionId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await endSuspension(await auditActor(viewer), viewer.companyId, suspensionId, String(formData.get("resumedOn") ?? ""));
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath(`/app/employees/${personId}`);
  return { ok: true, nonce: Date.now(), message: "Data reluării activității a fost salvată." };
}

export async function terminateContractAction(personId: string, contractId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await terminateContract(await auditActor(viewer), viewer.companyId, contractId, Object.fromEntries(formData));
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath(`/app/employees/${personId}`);
  redirect(`/app/employees/${personId}/contracts/${contractId}/terminate?saved=1`);
}

export async function updateLiquidationAction(personId: string, terminationId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await updateLiquidation(await auditActor(viewer), viewer.companyId, terminationId, Object.fromEntries(formData));
  if (!result.ok) return failed(result.fieldErrors, formData);
  revalidatePath(`/app/employees/${personId}`);
  return { ok: true, nonce: Date.now(), message: "Lichidarea a fost salvată." };
}

export async function cancelTerminationAction(personId: string, contractId: string, terminationId: string) {
  const viewer = await requireCompanyRole(["hr"]);
  await cancelTermination(await auditActor(viewer), viewer.companyId, terminationId);
  revalidatePath(`/app/employees/${personId}`);
  redirect(contractPath(personId, contractId));
}

export async function generateDocumentAction(source: GenerationSource, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const manual = Object.fromEntries(Object.entries(raw).filter(([k]) => k.startsWith("m_")).map(([k, v]) => [k.slice(2), v]));
  const kind = raw.registerKind;
  const result = await generateDocument(await auditActor(viewer), viewer.companyId, {
    ...source,
    manual,
    register: kind && isRegisterKind(kind) ? { kind, number: Number(raw.registerNumber), confirmDuplicate: raw.confirmDuplicate === "on" } : null,
  });
  if (!result.ok) {
    const fieldErrors = Object.fromEntries(Object.entries(result.fieldErrors ?? {}).map(([k, v]) => [k === "registerNumber" ? k : `m_${k}`, v]));
    return failed(fieldErrors, formData, result.message);
  }
  revalidatePath("/app/documents");
  redirect(`/app/documents/${result.id}?created=1`);
}
