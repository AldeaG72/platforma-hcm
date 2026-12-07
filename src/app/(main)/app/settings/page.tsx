import type { Metadata } from "next";
import { CompanyForm } from "@/components/company/company-form";
import { Card, CardContent } from "@/components/ui/card";
import { requireCompanyRole } from "@/lib/viewer";
import { getCompany } from "@/server/companies";
import { updateOwnCompanyAction } from "./actions";

export const metadata: Metadata = { title: "Setări firmă" };

export default async function CompanySettingsPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const company = await getCompany({ companyId: viewer.companyId }, viewer.companyId);
  if (!company) return null;
  return (
    <Card>
      <CardContent className="pt-5">
        <p className="mb-5 text-sm text-muted-foreground">
          Aceste date apar în contracte, acte adiționale și decizii. Orice modificare se înregistrează în jurnal.
        </p>
        <CompanyForm action={updateOwnCompanyAction} defaults={company} submitLabel="Salvează" />
      </CardContent>
    </Card>
  );
}
