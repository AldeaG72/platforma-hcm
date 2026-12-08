import { requireCompanyRole } from "@/lib/viewer";
import { getAlertSettings } from "@/server/alerts";
import { AlertSettingsForm } from "./form";

export const metadata = { title: "Praguri alerte" };

/** HR sets when each alert appears and becomes urgent (SPEC §6.20, praguri setabile de HR). */
export default async function AlertSettingsPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const settings = await getAlertSettings(viewer.companyId);
  return (
    <div className="grid gap-6">
      <p className="text-sm text-muted-foreground">
        Stabiliți cu câte zile înainte de termen apare fiecare alertă și când devine urgentă. Termenele depășite apar mereu ca depășite. Alertele dezactivate nu mai apar nici la HR, nici la manageri. Modificările se aplică imediat și se
        trec în istoricul modificărilor.
      </p>
      <AlertSettingsForm settings={settings} />
    </div>
  );
}
