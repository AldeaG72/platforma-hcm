import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { myAckDocuments } from "@/server/acknowledgements";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { myRequestDocuments } from "@/server/document-requests";
import { signedFileUrl } from "@/server/documents";
import { myPayrollDocuments } from "@/server/payroll";
import { mySignedDocuments } from "@/server/self-service";

export const metadata = { title: "Documentele mele" };

const date = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeZone: "Europe/Bucharest" });

type Row = { key: string; title: string; when: Date | null; documentId: string };

function DocTable({ rows, userId, whenLabel }: { rows: Row[]; userId: string; whenLabel: string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Document</TableHead>
          <TableHead className="hidden sm:table-cell">{whenLabel}</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((d) => (
          <TableRow key={d.key}>
            <TableCell className="font-medium">{d.title}</TableCell>
            <TableCell className="hidden sm:table-cell">{d.when ? date.format(d.when) : "—"}</TableCell>
            <TableCell className="text-right">
              <a href={signedFileUrl(d.documentId, userId)} className="text-sm font-medium text-primary hover:underline">
                Descarcă
              </a>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Only final documents (SPEC §6.9): signed documents, payslips, certificates; never drafts. */
export default async function MyDocumentsPage() {
  const viewer = await requireCompanyRole(["employee"]);
  const actor = await leaveActorOf(viewer);
  const [acks, signed, payroll, requests] = await Promise.all([
    myAckDocuments(actor),
    mySignedDocuments(actor),
    viewer.personId ? myPayrollDocuments(viewer.companyId, viewer.personId) : [],
    viewer.personId ? myRequestDocuments(viewer.companyId, viewer.personId) : [],
  ]);
  const seen = new Set<string>();
  const once = (rows: Row[]) => rows.filter((r) => (seen.has(r.documentId) ? false : (seen.add(r.documentId), true)));
  const certificates = once(requests.filter((r) => r.documentId).map((r) => ({ key: `r${r.id}`, title: `${r.title}${r.registerNo ? ` nr. ${r.registerNo}` : ""}`, when: r.updatedAt, documentId: r.documentId! })));
  const docs = once(signed.map((d) => ({ key: `g${d.id}`, title: d.title, when: d.signedAt, documentId: d.documentId })));
  const payslips = once(payroll.filter((p) => p.kind === "payslip").map((p) => ({ key: `p${p.id}`, title: p.title, when: p.publishedAt, documentId: p.documentId! })));
  const other = once(payroll.filter((p) => p.kind !== "payslip").map((p) => ({ key: `p${p.id}`, title: p.title, when: p.publishedAt, documentId: p.documentId! })));
  const empty = !acks.length && !certificates.length && !docs.length && !payslips.length && !other.length;
  return (
    <div className="grid gap-4">
      <PageHeader title="Documentele mele" description="Documentele finale: contract și acte semnate, fluturașii de salariu, adeverințele cerute." />
      {empty ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Nu există încă documente în contul dumneavoastră.</CardContent>
        </Card>
      ) : null}
      {acks.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">De luat la cunoștință</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <ul className="grid gap-2">
              {acks.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <span>
                    <Link href={`/app/me/acknowledgements/${a.id}`} className="font-medium text-primary hover:underline">
                      {a.title}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      {a.kindLabel} · versiunea {a.currentVersion}
                    </span>
                  </span>
                  {a.status === "confirmed" ? (
                    <Badge variant="success">Luat la cunoștință{a.confirmedAt ? ` · ${date.format(a.confirmedAt)}` : ""}</Badge>
                  ) : (
                    <Badge variant="warning">{a.status === "outdated" ? "Versiune nouă – de citit" : "De citit"}</Badge>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
      {payslips.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Fluturași de salariu</CardTitle>
          </CardHeader>
          <DocTable rows={payslips} userId={viewer.user.id} whenLabel="Publicat" />
        </Card>
      ) : null}
      {certificates.length || other.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Adeverințe și alte documente</CardTitle>
          </CardHeader>
          <DocTable rows={[...certificates, ...other]} userId={viewer.user.id} whenLabel="Data" />
        </Card>
      ) : null}
      {docs.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Contract și acte semnate</CardTitle>
          </CardHeader>
          <DocTable rows={docs} userId={viewer.user.id} whenLabel="Semnat" />
        </Card>
      ) : null}
    </div>
  );
}
