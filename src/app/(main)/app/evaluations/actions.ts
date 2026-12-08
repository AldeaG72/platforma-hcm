"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formValues, type FormState } from "@/lib/form";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { acknowledgeEvaluation, closeCycle, createCycle, setEvaluator, submitManager, submitSelf } from "@/server/performance";

const fail = (fieldErrors: Record<string, string[]>, formData: FormData, message?: string): FormState => ({ ok: false, message: message ?? "Verificați câmpurile marcate.", fieldErrors, values: formValues(formData), nonce: Date.now() });

/** HR opens a cycle. */
export async function createCycleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const res = await createCycle(await leaveActorOf(viewer), Object.fromEntries(formData));
  if (!res.ok) return fail(res.fieldErrors, formData, res.message);
  redirect(`/app/evaluations/${res.id}`);
}

export async function closeCycleAction(cycleId: string) {
  const viewer = await requireCompanyRole(["hr"]);
  await closeCycle(await leaveActorOf(viewer), cycleId);
  revalidatePath(`/app/evaluations/${cycleId}`);
}

export async function setEvaluatorAction(evaluationId: string, cycleId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const res = await setEvaluator(await leaveActorOf(viewer), evaluationId, String(formData.get("evaluatorPersonId") ?? ""));
  if (!res.ok) return fail(res.fieldErrors, formData, res.message);
  revalidatePath(`/app/evaluations/${cycleId}`);
  return { ok: true, message: "Evaluatorul a fost schimbat.", nonce: Date.now() };
}

async function anyone() {
  const viewer = await requireCompanyRole(["hr", "manager", "employee"]);
  return leaveActorOf(viewer);
}

export async function selfAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const res = await submitSelf(await anyone(), id, Object.fromEntries(formData));
  if (!res.ok) return fail(res.fieldErrors, formData, res.message);
  revalidatePath(`/app/evaluation/${id}`);
  return { ok: true, message: "Autoevaluarea a fost trimisă.", nonce: Date.now() };
}

export async function managerAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const res = await submitManager(await anyone(), id, Object.fromEntries(formData));
  if (!res.ok) return fail(res.fieldErrors, formData, res.message);
  revalidatePath(`/app/evaluation/${id}`);
  return { ok: true, message: "Evaluarea a fost trimisă. Angajatul o poate vedea acum.", nonce: Date.now() };
}

export async function acknowledgeAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const res = await acknowledgeEvaluation(await anyone(), id, String(formData.get("comment") ?? ""));
  if (!res.ok) return fail(res.fieldErrors, formData, res.message);
  revalidatePath(`/app/evaluation/${id}`);
  return { ok: true, message: "Ați confirmat că ați luat la cunoștință evaluarea.", nonce: Date.now() };
}
