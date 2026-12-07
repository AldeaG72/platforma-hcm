"use server";

import { revalidatePath } from "next/cache";
import { formValues, type FormState } from "@/lib/form";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { addRegisterEntry, isRegisterKind, setStartNumber } from "@/server/registers";

export async function addEntryAction(kind: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  if (!isRegisterKind(kind)) return { ok: false, message: "Registru necunoscut." };
  const result = await addRegisterEntry(await auditActor(viewer), viewer.companyId, kind, Object.fromEntries(formData));
  if (!result.ok) {
    const message = "message" in result && result.message ? result.message : "Verificați câmpurile marcate.";
    return { ok: false, message, fieldErrors: result.fieldErrors, values: formValues(formData), nonce: Date.now() };
  }
  revalidatePath("/app/registers");
  return { ok: true, nonce: Date.now(), message: "Înregistrarea a fost adăugată." };
}

export async function setStartNumberAction(kind: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  if (!isRegisterKind(kind)) return { ok: false, message: "Registru necunoscut." };
  const result = await setStartNumber(await auditActor(viewer), viewer.companyId, kind, formData.get("startNumber"));
  if (!result.ok) return { ok: false, fieldErrors: result.fieldErrors, message: "Număr invalid.", values: formValues(formData), nonce: Date.now() };
  revalidatePath("/app/registers");
  return { ok: true, nonce: Date.now(), message: "Numărul de pornire a fost salvat." };
}
