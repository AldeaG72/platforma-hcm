"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formValues, type FormState } from "@/lib/form";
import { auditActor, leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import {
  AccessError,
  cancelLeave,
  createCorrection,
  decideLeave,
  markSickOriginal,
  resolveCorrection,
  setCarryover,
  setManagerVisibility,
  submitLeave,
  updateLeaveSettings,
} from "@/server/leave";
import { createEmployeeAccount, resendEmployeeInvitation } from "@/server/self-service";

// Every action resolves the actor from the session; the services check what
// that actor may do (HR, the employee themself, or a manager above them).

const denied: FormState = { ok: false, message: "Nu aveți dreptul să faceți această operațiune." };
const failed = (result: { fieldErrors: Record<string, string[]> }, formData: FormData, message = "Verificați câmpurile marcate."): FormState => ({
  ok: false,
  message: result.fieldErrors._form?.[0] ?? message,
  fieldErrors: result.fieldErrors,
  values: formValues(formData),
  nonce: Date.now(),
});

function refresh() {
  for (const p of ["/app/leave", "/app/me", "/app/me/requests", "/app/team", "/app/team/approvals", "/app/team/calendar"]) revalidatePath(p);
}

export async function submitLeaveAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr", "employee", "manager"]);
  const actor = await leaveActorOf(viewer);
  const file = formData.get("file");
  let result;
  try {
    result = await submitLeave(actor, Object.fromEntries([...formData.entries()].filter(([k]) => k !== "file")), file instanceof File ? file : null);
  } catch (err) {
    if (err instanceof AccessError) return denied;
    throw err;
  }
  if (!result.ok) return failed(result, formData);
  refresh();
  redirect(`/app/leave/${result.requestId}?submitted=1${result.warning ? `&warning=${encodeURIComponent(result.warning)}` : ""}`);
}

export async function decideAction(requestId: string, decision: "approve" | "reject", _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr", "manager"]);
  try {
    const result = await decideLeave(await leaveActorOf(viewer), requestId, decision, String(formData.get("reason") ?? ""));
    if (!result.ok) return failed(result, formData);
  } catch (err) {
    if (err instanceof AccessError) return denied;
    throw err;
  }
  refresh();
  revalidatePath(`/app/leave/${requestId}`);
  return { ok: true, nonce: Date.now(), message: decision === "approve" ? "Cererea a fost aprobată." : "Cererea a fost respinsă." };
}

export async function cancelAction(requestId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr", "employee", "manager"]);
  try {
    const result = await cancelLeave(await leaveActorOf(viewer), requestId, { reason: String(formData.get("reason") ?? ""), cancelFrom: String(formData.get("cancelFrom") ?? "") });
    if (!result.ok) return failed(result, formData);
    refresh();
    revalidatePath(`/app/leave/${requestId}`);
    return { ok: true, nonce: Date.now(), message: result.pending ? "Cererea de anulare a fost trimisă spre aprobare." : "Concediul a fost anulat." };
  } catch (err) {
    if (err instanceof AccessError) return denied;
    throw err;
  }
}

export async function originalAction(requestId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await markSickOriginal(await leaveActorOf(viewer), requestId, String(formData.get("receivedOn") ?? ""));
  if (!result.ok) return failed(result, formData);
  refresh();
  revalidatePath(`/app/leave/${requestId}`);
  return { ok: true, nonce: Date.now(), message: "Originalul certificatului a fost înregistrat." };
}

export async function carryoverAction(personId: string, contractId: string, year: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await setCarryover(await auditActor(viewer), viewer.companyId, contractId, year, Object.fromEntries(formData));
  if (!result.ok) return failed(result, formData);
  revalidatePath(`/app/employees/${personId}`);
  return { ok: true, nonce: Date.now(), message: "Zilele reportate au fost salvate." };
}

export async function leaveSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await updateLeaveSettings(await auditActor(viewer), viewer.companyId, Object.fromEntries(formData));
  if (!result.ok) return failed(result, formData);
  revalidatePath("/app/settings/leave");
  return { ok: true, nonce: Date.now(), message: "Regulile de concediu au fost salvate." };
}

export async function visibilityAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const managerPersonId = String(formData.get("managerPersonId") ?? "") || null;
  const result = await setManagerVisibility(await auditActor(viewer), viewer.companyId, managerPersonId, Object.fromEntries(formData), formData.get("remove") === "1");
  if (!result.ok) return failed(result, formData);
  revalidatePath("/app/settings/visibility");
  return { ok: true, nonce: Date.now(), message: "Setările de vizibilitate au fost salvate." };
}

export async function correctionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["employee"]);
  try {
    const result = await createCorrection(await leaveActorOf(viewer), String(formData.get("message") ?? ""));
    if (!result.ok) return failed(result, formData);
  } catch (err) {
    if (err instanceof AccessError) return denied;
    throw err;
  }
  revalidatePath("/app/me/profile");
  return { ok: true, nonce: Date.now(), message: "Cererea a fost trimisă către HR." };
}

export async function resolveCorrectionAction(id: string, status: "resolved" | "rejected", _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await resolveCorrection(await leaveActorOf(viewer), id, status, String(formData.get("response") ?? ""));
  if (!result.ok) return failed(result, formData);
  revalidatePath("/app/leave");
  return { ok: true, nonce: Date.now(), message: status === "resolved" ? "Marcată ca rezolvată." : "Cererea a fost respinsă." };
}

export async function createAccountAction(personId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await createEmployeeAccount(await auditActor(viewer), viewer.companyId, personId, Object.fromEntries(formData));
  if (!result.ok) return failed(result, formData);
  revalidatePath(`/app/employees/${personId}`);
  return {
    ok: true,
    nonce: Date.now(),
    message: result.invitationUrl ? "Contul a fost creat și invitația a fost trimisă pe email." : "Contul existent a fost legat de angajat; persoana se poate autentifica deja.",
  };
}

export async function resendAccountInvitationAction(personId: string) {
  const viewer = await requireCompanyRole(["hr"]);
  await resendEmployeeInvitation(await auditActor(viewer), viewer.companyId, personId);
  revalidatePath(`/app/employees/${personId}`);
}
