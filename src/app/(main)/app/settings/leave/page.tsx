import { getLeaveSetup } from "@/server/leave";
import { requireCompanyRole } from "@/lib/viewer";
import { LeaveSettingsForm } from "./form";

export const metadata = { title: "Setări concedii" };

export default async function LeaveSettingsPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const { setting, types } = await getLeaveSetup(viewer.companyId);
  return (
    <LeaveSettingsForm
      setting={{ rounding: setting.rounding, carryoverMonths: setting.carryoverMonths, sickOriginalDay: setting.sickOriginalDay }}
      types={types.map((t) => ({ id: t.id, key: t.key, code: t.code, name: t.name, kind: t.kind, eventDays: t.eventDays, unit: t.unit, isActive: t.isActive, documentLabel: t.documentLabel, paid: t.paid }))}
    />
  );
}
