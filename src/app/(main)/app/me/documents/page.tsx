import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { signedFileUrl } from "@/server/documents";
import { mySignedDocuments } from "@/server/self-service";

export const metadata = { title: "Documentele mele" };

const date = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeZone: "Europe/Bucharest" });

/** Only signed documents (SPEC §6.9): drafts and generated, unsigned files are not shown. */
export default async function MyDocumentsPage() {
  const viewer = await requireCompanyRole(["employee"]);
  const docs = await mySignedDocuments(await leaveActorOf(viewer));
  return (
    <>
      <PageHeader title="Documentele mele" description="Documentele semnate din dosarul de personal: contract, acte adiționale, decizii." />
      {docs.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Nu există încă documente semnate în dosarul dumneavoastră.</CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead className="hidden sm:table-cell">Semnat</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {docs.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">{d.title}</TableCell>
                  <TableCell className="hidden sm:table-cell">{d.signedAt ? date.format(d.signedAt) : "—"}</TableCell>
                  <TableCell className="text-right">
                    <a href={signedFileUrl(d.documentId, viewer.user.id)} className="text-sm font-medium text-primary hover:underline">
                      Descarcă
                    </a>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}
