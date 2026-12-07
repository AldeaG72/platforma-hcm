"use server";

import { isAPIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { withContext } from "@/db/context";
import { isPrivileged } from "@/lib/access";
import { recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import type { FormState } from "@/lib/form";
import { checkPassword } from "@/lib/password-policy";
import { auditActor, requireViewer } from "@/lib/viewer";

export async function changePasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireViewer({ allowMissing2fa: true });
  const current = String(formData.get("currentPassword") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password !== confirm) return { ok: false, fieldErrors: { confirm: ["Parolele nu coincid."] } };
  const problems = checkPassword(password, viewer.user.email);
  if (problems.length) return { ok: false, fieldErrors: { password: problems } };
  try {
    await auth.api.changePassword({
      body: { currentPassword: current, newPassword: password, revokeOtherSessions: true },
      headers: await headers(),
    });
  } catch (err) {
    if (isAPIError(err) && /password/i.test(err.message) && err.statusCode === 400) {
      return { ok: false, fieldErrors: { currentPassword: ["Parola actuală este greșită."] } };
    }
    return { ok: false, message: isAPIError(err) ? err.message : "Parola nu a putut fi schimbată." };
  }
  const actor = await auditActor(viewer);
  await withContext({ userId: viewer.user.id }, (tx) =>
    recordAudit(tx, actor, { companyId: null, action: "auth.password_changed", entityType: "user", entityId: viewer.user.id }),
  );
  return { ok: true, message: "Parola a fost schimbată. Celelalte sesiuni deschise au fost închise." };
}

export type TwoFactorSetupState = FormState & {
  step?: "password" | "scan";
  qrDataUrl?: string;
  secret?: string;
  backupCodes?: string[];
};

export async function startTwoFactorAction(_prev: TwoFactorSetupState, formData: FormData): Promise<TwoFactorSetupState> {
  await requireViewer({ allowMissing2fa: true });
  const password = String(formData.get("password") ?? "");
  try {
    const result = await auth.api.enableTwoFactor({ body: { password, method: "totp" }, headers: await headers() });
    if (result.method !== "totp") throw new Error("Unexpected 2FA method");
    const secret = new URL(result.totpURI).searchParams.get("secret") ?? "";
    const qrDataUrl = await QRCode.toDataURL(result.totpURI, { margin: 1, width: 220 });
    return { step: "scan", qrDataUrl, secret, backupCodes: result.backupCodes };
  } catch (err) {
    if (isAPIError(err) && err.statusCode === 400) {
      return { step: "password", ok: false, fieldErrors: { password: ["Parola este greșită."] } };
    }
    return { step: "password", ok: false, message: "Nu am putut porni activarea. Încercați din nou." };
  }
}

export async function confirmTwoFactorAction(prev: TwoFactorSetupState, formData: FormData): Promise<TwoFactorSetupState> {
  const viewer = await requireViewer({ allowMissing2fa: true });
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  try {
    await auth.api.verifyTOTP({ body: { code }, headers: await headers() });
  } catch {
    return { ...prev, ok: false, fieldErrors: { code: ["Cod incorect. Verificați ora telefonului și încercați din nou."] } };
  }
  const actor = await auditActor(viewer);
  await withContext({ userId: viewer.user.id }, (tx) =>
    recordAudit(tx, actor, { companyId: null, action: "auth.2fa_enabled", entityType: "user", entityId: viewer.user.id }),
  );
  redirect("/account/security?enabled=1");
}

export async function disableTwoFactorAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireViewer();
  if (isPrivileged(viewer.user.isPlatformAdmin, viewer.memberships) && process.env.REQUIRE_2FA_FOR_PRIVILEGED !== "false") {
    return { ok: false, message: "Verificarea în doi pași este obligatorie pentru rolul dumneavoastră." };
  }
  try {
    await auth.api.disableTwoFactor({ body: { password: String(formData.get("password") ?? "") }, headers: await headers() });
  } catch {
    return { ok: false, fieldErrors: { password: ["Parola este greșită."] } };
  }
  const actor = await auditActor(viewer);
  await withContext({ userId: viewer.user.id }, (tx) =>
    recordAudit(tx, actor, { companyId: null, action: "auth.2fa_disabled", entityType: "user", entityId: viewer.user.id }),
  );
  redirect("/account/security");
}
