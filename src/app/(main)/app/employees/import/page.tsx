import { PageHeader } from "@/components/page-header";
import { requireCompanyRole } from "@/lib/viewer";
import { ImportFlow } from "./import-flow";

export default async function ImportPage() {
  await requireCompanyRole(["hr"]);
  return (
    <div className="max-w-5xl">
      <PageHeader title="Import angajați din Excel" description="Verificare înainte de salvare; totul se salvează deodată sau nimic." />
      <ImportFlow />
    </div>
  );
}
