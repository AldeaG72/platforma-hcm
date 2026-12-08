import Link from "next/link";
import { RequestStatusBadge, when } from "@/components/payroll/request-ui";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ageInDays, REQUEST_BOARD, REQUEST_STATUS_LABELS } from "@/lib/payroll";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { requestBoard } from "@/server/document-requests";

export const metadata = { title: "Solicitări" };

const HINT: Record<string, string> = {
  new: "De validat sau respins",
  at_provider: "Furnizorul pregătește documentul",
  to_check: "Verificați documentul furnizorului",
  to_sign: "Înregistrați, semnați, încărcați scanul",
  done: "Ultimele 60 de zile",
};

/** HR board of document requests (SPEC §6.13): one column per stage, with the age of each request. */
export default async function RequestsPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const rows = await requestBoard({ audit: await auditActor(viewer), companyId: viewer.companyId, role: "hr" });
  const closed = rows.filter((r) => r.status === "rejected" || r.status === "cancelled").reverse();
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title="Solicitări de documente"
        description="Adeverințele și extrasele cerute de angajați. Cele „doar HR” se generează din model; cele „cu outsourcing” merg la furnizorul payroll, apoi revin la HR pentru înregistrare și semnare."
        actions={
          <Link href="/app/settings/requests" className="text-sm text-primary hover:underline">
            Tipuri de documente
          </Link>
        }
      />
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        {REQUEST_BOARD.map((status) => {
          const list = rows.filter((r) => r.status === status);
          if (status === "done") list.reverse();
          return (
            <section key={status} className="grid content-start gap-2 rounded-lg border bg-muted/30 p-2" aria-label={REQUEST_STATUS_LABELS[status]}>
              <header className="px-1">
                <h2 className="flex items-center justify-between text-sm font-medium">
                  {REQUEST_STATUS_LABELS[status]} <Badge variant="outline">{list.length}</Badge>
                </h2>
                <p className="text-xs text-muted-foreground">{HINT[status]}</p>
              </header>
              {list.map((r) => {
                const age = ageInDays(r.createdAt);
                return (
                  <Link key={r.id} href={`/app/requests/${r.id}`} className="grid gap-0.5 rounded-md border bg-background p-2 text-sm shadow-xs hover:border-primary">
                    <span className="font-medium">{r.typeName}</span>
                    <span>{r.name}</span>
                    <span className="text-xs text-muted-foreground">
                      marca {r.employeeNo} · {r.route === "outsourcing" ? "outsourcing" : "doar HR"}
                      {status !== "done" ? (
                        <>
                          {" · "}
                          <span className={age >= 5 ? "font-medium text-destructive" : ""}>{age === 0 ? "azi" : `${age} ${age === 1 ? "zi" : "zile"}`}</span>
                        </>
                      ) : null}
                    </span>
                  </Link>
                );
              })}
            </section>
          );
        })}
      </div>
      {closed.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Respinse și anulate (ultimele 60 de zile)</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Document</TableHead>
                  <TableHead>Angajat</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Stadiu</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {closed.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link href={`/app/requests/${r.id}`} className="text-primary hover:underline">
                        {r.typeName}
                      </Link>
                    </TableCell>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="text-sm">{when.format(r.updatedAt)}</TableCell>
                    <TableCell>
                      <RequestStatusBadge status={r.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
