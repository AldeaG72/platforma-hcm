"use server";

import { revalidatePath } from "next/cache";
import { formValues, fromZodError, type FormState } from "@/lib/form";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { companyInput, DuplicateError, updateCompany } from "@/server/companies";
import { addHolidayOverride, deleteHolidayOverride } from "@/server/holidays";
import { activateTemplateVersion, saveDocumentSettings, uploadTemplate } from "@/server/hr-documents";
import { createSchedule, setScheduleActive } from "@/server/personnel";
import {
  createStructureItem,
  setStructureItemActive,
  updateStructureItem,
  type StructureKind,
} from "@/server/structure";

const KINDS: StructureKind[] = ["work_point", "department", "team", "cost_center"];
const assertKind = (kind: string): StructureKind => {
  if (!KINDS.includes(kind as StructureKind)) throw new Error("Invalid kind");
  return kind as StructureKind;
};

export async function updateOwnCompanyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const parsed = companyInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error, formData);
  try {
    await updateCompany(await auditActor(viewer), { companyId: viewer.companyId }, viewer.companyId, parsed.data);
  } catch (err) {
    if (err instanceof DuplicateError) return { ok: false, fieldErrors: { cui: [err.message] }, values: formValues(formData) };
    throw err;
  }
  revalidatePath("/app", "layout");
  return { ok: true, message: "Datele firmei au fost salvate." };
}

export async function createStructureAction(kind: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await createStructureItem(await auditActor(viewer), viewer.companyId, assertKind(kind), Object.fromEntries(formData));
  if (!result.ok) return { ok: false, fieldErrors: result.fieldErrors, values: formValues(formData) };
  revalidatePath("/app/settings/structure");
  return { ok: true, message: "Adăugat." };
}

export async function updateStructureAction(kind: string, id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await updateStructureItem(await auditActor(viewer), viewer.companyId, assertKind(kind), id, Object.fromEntries(formData));
  if (!result.ok) return { ok: false, fieldErrors: result.fieldErrors, values: formValues(formData) };
  revalidatePath("/app/settings/structure");
  return { ok: true, message: "Salvat." };
}

export async function setStructureActiveAction(kind: string, id: string, isActive: boolean) {
  const viewer = await requireCompanyRole(["hr"]);
  await setStructureItemActive(await auditActor(viewer), viewer.companyId, assertKind(kind), id, isActive);
  revalidatePath("/app/settings/structure");
}

export async function addHolidayOverrideAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await addHolidayOverride(await auditActor(viewer), viewer.companyId, Object.fromEntries(formData));
  if (!result.ok) return { ok: false, fieldErrors: result.fieldErrors, values: formValues(formData) };
  revalidatePath("/app/settings/holidays");
  return { ok: true, message: "Calendarul a fost actualizat." };
}

export async function deleteHolidayOverrideAction(id: string) {
  const viewer = await requireCompanyRole(["hr"]);
  await deleteHolidayOverride(await auditActor(viewer), viewer.companyId, id);
  revalidatePath("/app/settings/holidays");
}

export async function createScheduleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await createSchedule(await auditActor(viewer), viewer.companyId, Object.fromEntries(formData));
  if (!result.ok) return { ok: false, fieldErrors: result.fieldErrors, values: formValues(formData) };
  revalidatePath("/app/settings/schedules");
  return { ok: true, message: "Programul a fost adăugat." };
}

export async function setScheduleActiveAction(id: string, isActive: boolean) {
  const viewer = await requireCompanyRole(["hr"]);
  await setScheduleActive(await auditActor(viewer), viewer.companyId, id, isActive);
  revalidatePath("/app/settings/schedules");
}

export async function saveDocumentSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  await saveDocumentSettings(await auditActor(viewer), viewer.companyId, Object.fromEntries(formData));
  revalidatePath("/app/settings/documents");
  return { ok: true, nonce: Date.now(), message: "Valorile au fost salvate." };
}

export type TemplateUploadState = { ok?: boolean; message?: string; warnings?: string[]; nonce?: number };

export async function uploadTemplateAction(code: string, _prev: TemplateUploadState, formData: FormData): Promise<TemplateUploadState> {
  const viewer = await requireCompanyRole(["hr"]);
  const file = formData.get("file");
  const result = await uploadTemplate(await auditActor(viewer), viewer.companyId, code, file instanceof File ? file : null, String(formData.get("note") ?? ""));
  if (!result.ok) return { ok: false, message: result.error, nonce: Date.now() };
  revalidatePath("/app/settings/templates");
  return { ok: true, message: `Versiunea ${result.version} a fost încărcată și este folosită de acum.`, warnings: result.warnings, nonce: Date.now() };
}

export async function activateTemplateAction(code: string, version: number) {
  const viewer = await requireCompanyRole(["hr"]);
  await activateTemplateVersion(await auditActor(viewer), viewer.companyId, code, version);
  revalidatePath("/app/settings/templates");
}
