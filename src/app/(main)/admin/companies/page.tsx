import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { ActiveBadge } from "@/components/status-badges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo } from "@/lib/dates";
import { requirePlatformAdmin } from "@/lib/viewer";
import { listCompanies } from "@/server/companies";

export const metadata: Metadata = { title: "Firme" };

export default async function CompaniesPage() {
  await requirePlatformAdmin();
  const companies = await listCompanies();
  return (
    <>
      <PageHeader
        title="Firme"
        description="Firmele găzduite în platformă."
        actions={
          <Button asChild>
            <Link href="/admin/companies/new">Firmă nouă</Link>
          </Button>
        }
      />
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Denumire</TableHead>
              <TableHead>CUI</TableHead>
              <TableHead>Utilizatori HR</TableHead>
              <TableHead>Stare</TableHead>
              <TableHead>Creată la</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {companies.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  Nicio firmă încă. Începeți cu „Firmă nouă”.
                </TableCell>
              </TableRow>
            ) : (
              companies.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Link href={`/admin/companies/${c.id}`} className="font-medium text-primary hover:underline">
                      {c.name}
                    </Link>
                  </TableCell>
                  <TableCell>{c.cui}</TableCell>
                  <TableCell>{c.hrCount}</TableCell>
                  <TableCell>
                    <ActiveBadge active={c.isActive} />
                  </TableCell>
                  <TableCell>{formatRo(c.createdAt.toISOString().slice(0, 10))}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
