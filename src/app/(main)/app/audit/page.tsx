import type { Metadata } from "next";
import { AuditTable } from "@/components/audit-table";
import { PageHeader } from "@/components/page-header";
import { requireCompanyRole } from "@/lib/viewer";
import { listAudit } from "@/server/audit-queries";

export const metadata: Metadata = { title: "Jurnal" };

export default async function CompanyAuditPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const { page } = await searchParams;
  const result = await listAudit({ companyId: viewer.companyId }, { companyId: viewer.companyId, page: Number(page) || 1 });
  return (
    <>
      <PageHeader
        title="Jurnal de acces"
        description="Cine a modificat ce în firmă (valoare veche → nouă). Jurnalul nu poate fi modificat sau șters."
      />
      <AuditTable {...result} baseHref="/app/audit" />
    </>
  );
}
