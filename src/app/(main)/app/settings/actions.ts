"use server";

import { revalidatePath } from "next/cache";
import { formValues, fromZodError, type FormState } from "@/lib/form";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { companyInput, DuplicateError, updateCompany } from "@/server/companies";
import { addHolidayOverride, deleteHolidayOverride } from "@/server/holidays";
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
