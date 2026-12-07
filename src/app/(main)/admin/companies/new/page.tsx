import type { Metadata } from "next";
import { CompanyForm } from "@/components/company/company-form";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { requirePlatformAdmin } from "@/lib/viewer";
import { createCompanyAction } from "../../actions";

export const metadata: Metadata = { title: "Firmă nouă" };

export default async function NewCompanyPage() {
  await requirePlatformAdmin();
  return (
    <div className="max-w-3xl">
      <PageHeader title="Firmă nouă" description="După salvare veți putea invita primii utilizatori HR." />
      <Card>
        <CardContent className="pt-5">
          <CompanyForm action={createCompanyAction} submitLabel="Creează firma" />
        </CardContent>
      </Card>
    </div>
  );
}
