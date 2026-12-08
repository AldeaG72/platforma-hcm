"use server";

import { revalidatePath } from "next/cache";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { setCelebrationsConsent } from "@/server/celebrations";

/** The employee agrees (or no longer agrees) that colleagues see their birthday and work anniversary. */
export async function celebrationsConsentAction(value: boolean) {
  const viewer = await requireCompanyRole(["employee"]);
  await setCelebrationsConsent(await leaveActorOf(viewer), value);
  revalidatePath("/app/me/profile");
  revalidatePath("/app/me");
}
