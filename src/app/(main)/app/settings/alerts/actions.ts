"use server";

import { revalidatePath } from "next/cache";
import { formValues, type FormState } from "@/lib/form";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { saveAlertSettings } from "@/server/alerts";

/** HR saves the company's alert thresholds (Setări → Alerte). */
export async function alertSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await saveAlertSettings(await leaveActorOf(viewer), formData);
  if (!result.ok)
    return { ok: false, message: result.fieldErrors._form?.[0] ?? "Verificați câmpurile marcate.", fieldErrors: result.fieldErrors, values: formValues(formData), nonce: Date.now() };
  revalidatePath("/app/settings/alerts");
  revalidatePath("/app/alerts");
  return { ok: true, nonce: Date.now(), message: "Pragurile alertelor au fost salvate." };
}
