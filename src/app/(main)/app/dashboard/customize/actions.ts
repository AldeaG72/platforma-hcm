"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { layoutFromForm } from "@/lib/dashboard";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { resetLayout, saveLayout } from "@/server/dashboard";

/** Saves the HR user's own dashboard, or the company default for users without one (SPEC §6.16). */
export async function saveDashboardAction(fd: FormData) {
  const actor = await leaveActorOf(await requireCompanyRole(["hr"]));
  const layout = layoutFromForm(fd);
  const asDefault = fd.get("scope") === "company";
  await saveLayout(actor, layout, asDefault);
  revalidatePath("/app");
  redirect(asDefault ? "/app/dashboard/customize?saved=company" : "/app");
}

export async function resetDashboardAction() {
  const actor = await leaveActorOf(await requireCompanyRole(["hr"]));
  await resetLayout(actor);
  revalidatePath("/app");
  redirect("/app");
}
