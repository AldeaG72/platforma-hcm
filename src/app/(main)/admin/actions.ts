"use server";

import { testMailbox } from "@/lib/email";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fromZodError, formValues, type FormState } from "@/lib/form";
import {
  addCompanyHrUser,
  companyInput,
  createCompany,
  DuplicateError,
  inviteInput,
  removeCompanyRole,
  setCompanyActive,
  updateCompany,
} from "@/server/companies";
import { resendInvitation, setUserBlocked } from "@/server/users";
import { auditActor, requirePlatformAdmin } from "@/lib/viewer";

const devLink = (url: string | null) =>
  url && (process.env.NODE_ENV !== "production" || testMailbox()) ? ` (dezvoltare: emailul se vede în /dev/emails)` : "";

export async function createCompanyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requirePlatformAdmin();
  const parsed = companyInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error, formData);
  let id: string;
  try {
    id = await createCompany(await auditActor(viewer), parsed.data);
  } catch (err) {
    if (err instanceof DuplicateError) return { ok: false, fieldErrors: { cui: [err.message] }, values: formValues(formData) };
    throw err;
  }
  redirect(`/admin/companies/${id}?created=1`);
}

export async function updateCompanyAction(companyId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requirePlatformAdmin();
  const parsed = companyInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error, formData);
  try {
    await updateCompany(await auditActor(viewer), { platformAdmin: true }, companyId, parsed.data);
  } catch (err) {
    if (err instanceof DuplicateError) return { ok: false, fieldErrors: { cui: [err.message] }, values: formValues(formData) };
    throw err;
  }
  revalidatePath(`/admin/companies/${companyId}`);
  return { ok: true, message: "Datele firmei au fost salvate." };
}

export async function inviteHrAction(companyId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requirePlatformAdmin();
  const parsed = inviteInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error, formData);
  try {
    const { invitationUrl } = await addCompanyHrUser(await auditActor(viewer), { platformAdmin: true }, companyId, parsed.data);
    revalidatePath(`/admin/companies/${companyId}`);
    return {
      ok: true,
      message: invitationUrl
        ? `Invitația a fost trimisă către ${parsed.data.email}. Linkul este valabil 48 de ore${devLink(invitationUrl)}.`
        : `${parsed.data.email} are deja cont activ; a primit rolul HR în această firmă.`,
    };
  } catch (err) {
    if (err instanceof DuplicateError) return { ok: false, message: err.message, values: formValues(formData) };
    throw err;
  }
}

export async function removeHrAction(companyId: string, userId: string) {
  const viewer = await requirePlatformAdmin();
  await removeCompanyRole(await auditActor(viewer), { platformAdmin: true }, companyId, userId, "hr");
  revalidatePath(`/admin/companies/${companyId}`);
}

export async function setCompanyActiveAction(companyId: string, isActive: boolean) {
  const viewer = await requirePlatformAdmin();
  await setCompanyActive(await auditActor(viewer), companyId, isActive);
  revalidatePath(`/admin/companies/${companyId}`);
  revalidatePath("/admin/companies");
}

export async function setUserBlockedAction(userId: string, blocked: boolean) {
  const viewer = await requirePlatformAdmin();
  await setUserBlocked(await auditActor(viewer), userId, blocked);
  revalidatePath("/admin/users");
}

export async function resendInvitationAction(userId: string, companyName: string | null) {
  const viewer = await requirePlatformAdmin();
  await resendInvitation(await auditActor(viewer), userId, companyName);
  revalidatePath("/admin/users");
}
