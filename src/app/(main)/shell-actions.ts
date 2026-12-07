"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACTIVE_COMPANY_COOKIE, requireViewer } from "@/lib/viewer";

/** Switches the active company – only to one the user belongs to. */
export async function switchCompanyAction(formData: FormData) {
  const viewer = await requireViewer({ allowMissing2fa: true });
  const companyId = String(formData.get("companyId") ?? "");
  if (!viewer.memberships.some((m) => m.companyId === companyId)) redirect("/");
  (await cookies()).set(ACTIVE_COMPANY_COOKIE, companyId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  redirect("/app");
}
