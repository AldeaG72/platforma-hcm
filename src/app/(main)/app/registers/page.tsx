import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { requireCompanyRole } from "@/lib/viewer";
import { todayIso } from "@/server/personnel";
import { isRegisterKind, registerEntries, registerOverview } from "@/server/registers";
import { EntryForm, StartNumberForm } from "./forms";

export default async function RegistersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const sp = await searchParams;
  const kind = sp.r && isRegisterKind(sp.r) ? sp.r : "contracts";
  const [overview, { entries }] = await Promise.all([registerOverview(viewer.companyId), registerEntries(viewer.companyId, kind)]);
  const current = overview.find((o) => o.kind === kind)!;
  return (
    <div className="max-w-6xl">
      <PageHeader title="Registre" description="Numerele se introduc de HR; registrul arată ultimul număr folosit și avertizează la duplicate. Actele adiționale au numerotare proprie (AA1, AA2…) și nu trec prin registre." />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b" aria-label="Registre">
        {overview.map((o) => (
          <Link
            key={o.kind}
            href={`/app/registers?r=${o.kind}`}
            aria-current={o.kind === kind ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground", o.kind === kind && "border-primary font-medium text-primary")}
          >
            {o.label} <span className="text-xs">({o.count})</span>
          </Link>
        ))}
      </nav>
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{current.label}</CardTitle>
            <CardDescription>
              Ultimul număr folosit: <strong>{current.lastNumber ?? "—"}</strong> · următorul propus: <strong>{current.suggested}</strong>
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <EntryForm kind={kind} suggested={current.suggested} today={todayIso()} />
            <StartNumberForm kind={kind} value={current.startNumber} />
          </CardContent>
        </Card>
        {entries.length ? (
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nr.</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Obiect</TableHead>
                  <TableHead className="hidden md:table-cell">Pentru / de la</TableHead>
                  <TableHead className="hidden lg:table-cell">Introdus de</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">
                      {e.number}
                      {e.duplicate ? (
                        <Badge variant="warning" className="ml-2">
                          Duplicat
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{formatRo(e.entryDate)}</TableCell>
                    <TableCell>
                      {e.generatedDocumentId ? (
                        <Link href={`/app/documents/${e.generatedDocumentId}`} className="hover:underline">
                          {e.subject}
                        </Link>
                      ) : (
                        e.subject
                      )}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {e.personId ? (
                        <Link href={`/app/employees/${e.personId}`} className="hover:underline">
                          {e.personName ?? e.counterpart}
                        </Link>
                      ) : (
                        (e.counterpart ?? "—")
                      )}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">{e.createdByName}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        ) : (
          <p className="text-sm text-muted-foreground">Registrul este gol.</p>
        )}
      </div>
    </div>
  );
}
