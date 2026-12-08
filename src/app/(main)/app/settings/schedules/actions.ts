"use server";

import { revalidatePath } from "next/cache";
import { formValues, type FormState } from "@/lib/form";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { saveTimesheetSetting } from "@/server/timesheet";

/** HR sets the day a month's timesheet closes for managers (Setări → Programe de lucru). */
export async function timesheetSettingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await requireCompanyRole(["hr"]);
  const result = await saveTimesheetSetting(await leaveActorOf(viewer), { managerCloseDay: formData.get("managerCloseDay") });
  if (!result.ok) return { ok: false, message: "Verificați câmpul marcat.", fieldErrors: result.fieldErrors, values: formValues(formData), nonce: Date.now() };
  revalidatePath("/app/settings/schedules");
  revalidatePath("/app/timesheet");
  return { ok: true, nonce: Date.now(), message: "Regula de închidere a pontajului a fost salvată." };
}
