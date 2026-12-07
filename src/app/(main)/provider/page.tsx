import Link from "next/link";
import { PayrollStatusBadge } from "@/components/payroll/payroll-panel";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { monthNameRo } from "@/lib/timesheet";
import { requireProvider } from "@/lib/viewer";
import { latestPayrollMonths } from "@/server/payroll";
import { providerClients } from "@/server/providers";

export const metadata = { title: "Clienții mei" };

/** Payroll provider home (SPEC §6.14): the client companies and where each month stands. */
export default async function ProviderHome() {
  const viewer = await requireProvider();
  const clients = await providerClients(viewer.user.id, viewer.provider.id);
  const latest = await latestPayrollMonths(clients.map((c) => c.id));
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader title="Clienții mei" description={`${viewer.provider.name} – firmele pentru care faceți salarizarea. Vedeți doar firmele asociate furnizorului dumneavoastră.`} />
      {clients.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Firme client</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Firma</TableHead>
                  <TableHead>CUI</TableHead>
                  <TableHead>Ultima lună</TableHead>
                  <TableHead>Stadiu</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {clients.map((c) => {
                  const l = latest.get(c.id);
                  return (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">
                        <Link href={`/provider/${c.id}${l ? `?month=${l.month}` : ""}`} className="hover:underline">
                          {c.name}
                        </Link>
                      </TableCell>
                      <TableCell>{c.cui}</TableCell>
                      <TableCell className="capitalize">{l ? monthNameRo(l.month) : "–"}</TableCell>
                      <TableCell>
                        <PayrollStatusBadge status={l?.status ?? null} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Link href={`/provider/${c.id}/requests`} className="text-sm text-primary hover:underline">
                          Solicitări
                        </Link>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : (
        <Alert>Furnizorul nu are încă firme client asociate. Asocierea o face administratorul platformei.</Alert>
      )}
    </div>
  );
}
