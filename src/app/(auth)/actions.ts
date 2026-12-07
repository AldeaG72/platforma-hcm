"use server";

import { isAPIError } from "better-auth/api";
import { verifyPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { account, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import type { FormState } from "@/lib/form";
import { acceptInvitation } from "@/lib/invitations";
import { normaliseEmail } from "@/lib/login-throttle";
import { checkPassword } from "@/lib/password-policy";

const WRONG_CREDENTIALS = "Email sau parolă greșită.";

export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = normaliseEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  const values = { email };
  if (!email || !password) return { ok: false, message: "Completați emailul și parola.", values };

  let twoFactor = false;
  try {
    const result = await auth.api.signInEmail({ body: { email, password }, headers: await headers() });
    twoFactor = "twoFactorRedirect" in result && Boolean(result.twoFactorRedirect);
  } catch (err) {
    if (isAPIError(err) && err.statusCode === 429) return { ok: false, message: err.message, values };
    // A blocked / deactivated account is told so only when the password is right,
    // so that nobody without the password learns anything about the account.
    if (await isDisabledWithCorrectPassword(email, password)) {
      return { ok: false, message: "Contul este dezactivat. Contactați departamentul HR.", values };
    }
    if (!isAPIError(err)) console.error("sign-in failed", err);
    return { ok: false, message: WRONG_CREDENTIALS, values };
  }
  redirect(twoFactor ? "/login/2fa" : "/");
}

async function isDisabledWithCorrectPassword(email: string, password: string): Promise<boolean> {
  const [row] = await db
    .select({ status: user.status, hash: account.password })
    .from(user)
    .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, "credential")))
    .where(eq(user.email, email));
  if (!row?.hash || (row.status !== "blocked" && row.status !== "deactivated")) return false;
  return verifyPassword({ hash: row.hash, password });
}

export async function verifySecondFactorAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  const useBackup = formData.get("mode") === "backup";
  if (!code) return { ok: false, message: "Introduceți codul." };
  try {
    if (useBackup) {
      await auth.api.verifyBackupCode({ body: { code }, headers: await headers() });
    } else {
      await auth.api.verifyTOTP({ body: { code }, headers: await headers() });
    }
  } catch (err) {
    if (isAPIError(err) && err.statusCode === 429) return { ok: false, message: "Prea multe coduri greșite. Încercați mai târziu." };
    if (isAPIError(err) && err.statusCode === 401 && /two factor|cookie|session/i.test(err.message)) {
      return { ok: false, message: "Sesiunea de autentificare a expirat. Reveniți la pagina de login." };
    }
    return { ok: false, message: "Cod incorect. Verificați ora telefonului și încercați din nou." };
  }
  redirect("/");
}

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = normaliseEmail(String(formData.get("email") ?? ""));
  if (!z.email().safeParse(email).success) {
    return { ok: false, message: "Introduceți o adresă de email validă.", values: { email } };
  }
  try {
    await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
  } catch (err) {
    console.error("password reset request failed", err);
  }
  // Same answer whether or not the account exists (no account enumeration).
  return {
    ok: true,
    message: "Dacă adresa există în platformă, veți primi în câteva minute un email cu linkul de resetare (valabil 60 de minute).",
  };
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password !== confirm) return { ok: false, fieldErrors: { confirm: ["Parolele nu coincid."] } };
  const problems = checkPassword(password);
  if (problems.length) return { ok: false, fieldErrors: { password: problems } };
  try {
    await auth.api.resetPassword({ body: { token, newPassword: password } });
  } catch (err) {
    if (isAPIError(err) && err.statusCode === 400 && /token/i.test(err.message)) {
      return { ok: false, message: "Linkul de resetare nu mai este valid. Cereți unul nou." };
    }
    return { ok: false, message: isAPIError(err) ? err.message : "Parola nu a putut fi schimbată." };
  }
  return { ok: true, message: "Parola a fost schimbată. Vă puteți autentifica cu parola nouă." };
}

export async function acceptInvitationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password !== confirm) return { ok: false, fieldErrors: { confirm: ["Parolele nu coincid."] } };
  const result = await acceptInvitation(token, password);
  if (!result.ok) return { ok: false, fieldErrors: { password: result.errors } };
  try {
    await auth.api.signInEmail({ body: { email: result.email, password }, headers: await headers() });
  } catch {
    redirect("/login");
  }
  redirect("/");
}

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}

