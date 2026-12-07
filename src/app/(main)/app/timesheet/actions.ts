"use server";

import { revalidatePath } from "next/cache";
import { formValues, type FormState } from "@/lib/form";
import { isValidMonth } from "@/lib/timesheet";
import { auditActor, leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { AccessError } from "@/server/leave";
import { updateSchedulePattern } from "@/server/personnel";
import { saveContractMonth, validateTimesheet } from "@/server/timesheet";
import { addVariable, createVariableType, deleteVariable, importVariables, setVariableTypeActive } from "@/server/variables";

// Every action resolves the actor from the session; the services check what
// that actor may do (HR everything, a manager only the people below them).

const denied: FormState = { ok: false, message: "Nu aveți dreptul să faceți această operațiune." };

function refresh() {
  for (const p of ["/app/timesheet", "/app/team/hours", "/app/variables", "/app"]) revalidatePath(p, "layout");
}

export async function saveMonthAction(month: string, contractId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  if (!isValidMonth(month)) return denied;
  const viewer = await requireCompanyRole(["hr", "manager"]);
  try {
    const res = await saveContractMonth(await leaveActorOf(viewer), month, contractId, Object.fromEntries(formData.entries()));
    if (!res.ok) return { ok: false, message: res.message ?? "Verificați câmpurile marcate.", fieldErrors: res.fieldErrors, values: formValues(formData), nonce: Date.now() };
    refresh();
    return { ok: true, message: res.changed ? `Pontajul a fost salvat (${res.changed} ${res.changed === 1 ? "zi modificată" : "zile modificate"}).` : "Nu ați modificat nimic.", nonce: Date.now() };
  } catch (err) {
    if (err instanceof AccessError) return denied;
    throw err;
  }
}

export type ValidateState = FormState & { warnings?: string[] };

export async function validateAction(month: string, _prev: ValidateState, formData: FormData): Promise<ValidateState> {
  if (!isValidMonth(month)) return denied;
  const viewer = await requireCompanyRole(["hr"]);
  const res = await validateTimesheet(await leaveActorOf(viewer), month, formData.get("confirm") === "1");
  if (!res.ok) return { ok: false, message: res.message, warnings: res.warnings, nonce: Date.now() };
  refresh();
  return { ok: true, message: "Pontajul lunii a fost validat și blocat.", nonce: Date.now() };
}

export async function addVariableAction(month: string, _prev: FormState, formData: FormData): Promise<FormState> {
  if (!isValidMonth(month)) return denied;
  const viewer = await requireCompanyRole(["hr"]);
  const res = await addVariable(await leaveActorOf(viewer), month, Object.fromEntries(formData.entries()));
  if (!res.ok) return { ok: false, message: res.message ?? "Verificați câmpurile marcate.", fieldErrors: res.fieldErrors, values: formValues(formData), nonce: Date.now() };
  refresh();
  return { ok: true, message: "Variabila a fost adăugată.", nonce: Date.now() };
}

export async function deleteVariableAction(id: string) {
  const viewer = await requireCompanyRole(["hr"]);
  await deleteVariable(await leaveActorOf(viewer), id);
  refresh();
}

export type ImportState = FormState & { issues?: { row: number; message: string }[] };

export async function importVariablesAction(month: string, _prev: ImportState, formData: FormData): Promise<ImportState> {
  if (!isValidMonth(month)) return denied;
  const viewer = await requireCompanyRole(["hr"]);
  const file = formData.get("file");
  const res = await importVariables(await leaveActorOf(viewer), month, file instanceof File ? file : null);
  if (!res.ok) return { ok: false, message: res.message, issues: res.issues, nonce: Date.now() };
  refresh();
  return { ok: true, message: `Au fost importate ${res.added} ${res.added === 1 ? "rând" : "rânduri"}.`, nonce: Date.now() };
}

export async function createVariableTypeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const res = await createVariableType(await leaveActorOf(viewer), Object.fromEntries(formData.entries()));
  if (!res.ok) return { ok: false, message: "Verificați câmpurile marcate.", fieldErrors: res.fieldErrors, values: formValues(formData), nonce: Date.now() };
  revalidatePath("/app/settings/variables");
  return { ok: true, message: "Tipul a fost adăugat.", nonce: Date.now() };
}

export async function setVariableTypeActiveAction(id: string, active: boolean) {
  const viewer = await requireCompanyRole(["hr"]);
  await setVariableTypeActive(await leaveActorOf(viewer), id, active);
  revalidatePath("/app/settings/variables");
}

export async function schedulePatternAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const res = await updateSchedulePattern(await auditActor(viewer), viewer.companyId, id, Object.fromEntries(formData.entries()));
  if (!res.ok) return { ok: false, message: res.message ?? "Verificați câmpurile marcate.", fieldErrors: res.fieldErrors, values: formValues(formData), nonce: Date.now() };
  revalidatePath("/app/settings/schedules");
  refresh();
  return { ok: true, message: "Modelul programului a fost salvat.", nonce: Date.now() };
}
