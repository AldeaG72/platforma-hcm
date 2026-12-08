"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/payroll/forms";
import { auditActor, requirePlatformAdmin } from "@/lib/viewer";
import { addProviderUser, createProvider, removeProviderUser, setCompanyProvider } from "@/server/providers";

const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const flat = (e: Record<string, string[]>) => Object.values(e).flat().join(" ");

export async function createProviderAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const v = await requirePlatformAdmin();
  const res = await createProvider(await auditActor(v), Object.fromEntries(fd.entries()));
  if (!res.ok) return { ok: false, message: res.message ?? flat(res.fieldErrors), nonce: Date.now() };
  revalidatePath("/admin/providers");
  return { ok: true, message: "Furnizorul a fost creat.", nonce: Date.now() };
}

export async function addProviderUserAction(providerId: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  const v = await requirePlatformAdmin();
  const res = await addProviderUser(await auditActor(v), providerId, Object.fromEntries(fd.entries()));
  if (!res.ok) return { ok: false, message: res.message ?? flat(res.fieldErrors), nonce: Date.now() };
  revalidatePath("/admin/providers");
  return { ok: true, message: res.invitationUrl ? "Utilizatorul a fost adăugat și invitat (linkul este valabil 48 de ore)." : "Utilizatorul a fost adăugat.", nonce: Date.now() };
}

export async function removeProviderUserAction(providerId: string, userId: string): Promise<void> {
  const v = await requirePlatformAdmin();
  await removeProviderUser(await auditActor(v), providerId, userId);
  revalidatePath("/admin/providers");
}

export async function linkClientAction(providerId: string, _p: ActionState, fd: FormData): Promise<ActionState> {
  const v = await requirePlatformAdmin();
  const companyId = fd.get("companyId");
  if (!uuid(companyId)) return { ok: false, message: "Alegeți firma.", nonce: Date.now() };
  await setCompanyProvider(await auditActor(v), companyId, providerId);
  revalidatePath("/admin/providers");
  return { ok: true, message: "Firma a fost asociată.", nonce: Date.now() };
}

export async function unlinkClientAction(companyId: string): Promise<void> {
  const v = await requirePlatformAdmin();
  await setCompanyProvider(await auditActor(v), companyId, null);
  revalidatePath("/admin/providers");
}
