"use server";

import { revalidatePath } from "next/cache";
import { formValues, type FormState } from "@/lib/form";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { attachSignedCopy } from "@/server/hr-documents";

export async function uploadSignedCopyAction(generatedId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const file = formData.get("file");
  const result = await attachSignedCopy(await auditActor(viewer), viewer.companyId, generatedId, file instanceof File ? file : null);
  if (!result.ok) return { ok: false, fieldErrors: result.fieldErrors, message: result.fieldErrors.file?.[0] ?? "Verificați fișierul.", values: formValues(formData), nonce: Date.now() };
  revalidatePath("/app/documents");
  revalidatePath(`/app/documents/${generatedId}`);
  return { ok: true, nonce: Date.now(), message: "Copia semnată a fost încărcată în dosarul angajatului. Documentul este „semnat”." };
}
