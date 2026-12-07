import Link from "next/link";
import { RequestStatusBadge, when } from "@/components/payroll/request-ui";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ageInDays } from "@/lib/payroll";
import { auditActor, requireProviderClient } from "@/lib/viewer";
import { providerRequests } from "@/server/document-requests";
import { providerClients } from "@/server/providers";

export const metadata = { title: "Solicitări – client" };

/** Document requests sent to the provider (outsourcing route, after HR validation). */
export default async function ProviderRequestsPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params;
  const viewer = await requireProviderClient(companyId);
  const [rows, clients] = await Promise.all([providerRequests({ audit: await auditActor(viewer), companyId, role: "provider" }), providerClients(viewer.user.id, viewer.provider.id)]);
  const open = rows.filter((r) => r.status === "at_provider");
  const rest = rows.filter((r) => r.status !== "at_provider").reverse();
  const name = clients.find((c) => c.id === companyId)?.name ?? "";
  const table = (list: typeof rows, empty: string) =>
    list.length ? (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Document</TableHead>
            <TableHead>Angajat</TableHead>
            <TableHead>Primită</TableHead>
            <TableHead>Stadiu</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.map((r) => (
            <TableRow key={r.id}>
              <TableCell>
                <Link href={`/provider/${companyId}/requests/${r.id}`} className="font-medium text-primary hover:underline">
                  {r.typeName}
                </Link>
              </TableCell>
              <TableCell>
                {r.name} <span className="text-muted-foreground">(marca {r.employeeNo})</span>
              </TableCell>
              <TableCell className="text-sm">
                {when.format(r.createdAt)} · {ageInDays(r.createdAt)} zile
              </TableCell>
              <TableCell>
                <RequestStatusBadge status={r.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    ) : (
      <p className="text-sm text-muted-foreground">{empty}</p>
    );
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title={`Solicitări – ${name}`}
        description="Documentele cerute de angajați pe care HR le-a trimis la outsourcing. Încărcați documentul pregătit; HR îl verifică, îl înregistrează, îl semnează și îl publică."
        actions={
          <Link href={`/provider/${companyId}`} className="text-sm text-primary hover:underline">
            Luna de salarizare
          </Link>
        }
      />
      <Card>
        <CardContent className="grid gap-3 pt-6">
          <h2 className="font-medium">De pregătit ({open.length})</h2>
          {table(open, "Nicio solicitare de pregătit.")}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-3 pt-6">
          <h2 className="font-medium">Trimise la HR</h2>
          {table(rest, "Nimic încă.")}
        </CardContent>
      </Card>
    </div>
  );
}
