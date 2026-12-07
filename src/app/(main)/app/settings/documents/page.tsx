import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireCompanyRole } from "@/lib/viewer";
import { getDocumentSettings } from "@/server/hr-documents";
import { DocumentSettingsForm } from "./settings-form";

export default async function DocumentSettingsPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const values = await getDocumentSettings(viewer.companyId);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Valori pentru documente</CardTitle>
        <CardDescription>
          Textele firmei care se completează automat în contracte, acte adiționale și decizii. Valorile de telemuncă sunt propuse la generare și pot fi modificate pentru fiecare angajat.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DocumentSettingsForm values={values} />
      </CardContent>
    </Card>
  );
}
