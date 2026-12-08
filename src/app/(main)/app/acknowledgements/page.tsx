import Link from "next/link";
import { ActionForm } from "@/components/payroll/forms";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACK_KIND_LABELS, MIN_READ_SECONDS } from "@/lib/acknowledgements";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { listAckDocuments } from "@/server/acknowledgements";
import { listStructure } from "@/server/structure";
import { createAckAction } from "./actions";

export const metadata = { title: "Documente de luat la cunoștință" };

/** HR (SPEC §6.8): SSM training, internal rules and policies every employee must read and confirm. */
export default async function AcknowledgementsPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const [docs, structure] = await Promise.all([listAckDocuments(await leaveActorOf(viewer)), listStructure(viewer.companyId)]);
  const departments = structure.departments.filter((d) => d.isActive);
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title="Documente de luat la cunoștință"
        description={`Apar în contul fiecărui angajat vizat. Butonul „Am luat la cunoștință” devine activ după ce angajatul a parcurs toate paginile și a stat minimum ${MIN_READ_SECONDS} de secunde pe document. La o versiune nouă se cere o nouă confirmare.`}
      />
      <Card>
        <CardContent className="overflow-x-auto pt-6">
          {docs.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Document</TableHead>
                  <TableHead>Tip</TableHead>
                  <TableHead>Versiune</TableHead>
                  <TableHead>Confirmări</TableHead>
                  <TableHead>Stare</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {docs.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <Link href={`/app/acknowledgements/${d.id}`} className="font-medium text-primary hover:underline">
                        {d.title}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">{d.kindLabel}</TableCell>
                    <TableCell>v{d.currentVersion}</TableCell>
                    <TableCell>
                      <span className={d.confirmed < d.targets ? "font-medium text-destructive" : "text-success"}>
                        {d.confirmed} din {d.targets}
                      </span>
                    </TableCell>
                    <TableCell>{d.isActive ? <Badge variant="success">Publicat</Badge> : <Badge variant="secondary">Retras</Badge>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Nu ați publicat încă niciun document.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Publică un document</CardTitle>
          <CardDescription>PDF sau Word (se convertește în PDF). Paginile se afișează angajatului una sub alta, pe orice telefon.</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={createAckAction} submit="Publică" pendingText="Se pregătesc paginile…" encType="multipart/form-data">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="ack-title">Titlu *</Label>
                <Input id="ack-title" name="title" placeholder="ex. Regulament intern 2026" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ack-kind">Tip *</Label>
                <NativeSelect id="ack-kind" name="kind" defaultValue="internal_rules">
                  {Object.entries(ACK_KIND_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ack-desc">Descriere (opțional)</Label>
              <Textarea id="ack-desc" name="description" rows={2} />
            </div>
            {departments.length ? (
              <fieldset className="grid gap-1.5">
                <legend className="text-sm font-medium">Pentru cine (nimic bifat = toți angajații activi)</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {departments.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="departmentIds" value={d.id} /> {d.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="ack-file">Fișierul (PDF sau .docx) *</Label>
              <Input id="ack-file" name="file" type="file" accept=".pdf,.docx" required />
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
