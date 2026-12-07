import type { Metadata } from "next";
import { AuditTable } from "@/components/audit-table";
import { PageHeader } from "@/components/page-header";
import { requirePlatformAdmin } from "@/lib/viewer";
import { listAudit } from "@/server/audit-queries";

export const metadata: Metadata = { title: "Jurnal" };

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requirePlatformAdmin();
  const { page } = await searchParams;
  const result = await listAudit({ platformAdmin: true }, { page: Number(page) || 1 });
  return (
    <>
      <PageHeader
        title="Jurnal de acces"
        description="Toate acțiunile din platformă: autentificări, modificări de date (valoare veche → nouă), acordări de roluri. Jurnalul nu poate fi modificat."
      />
      <AuditTable {...result} baseHref="/admin/audit" showCompany />
    </>
  );
}
