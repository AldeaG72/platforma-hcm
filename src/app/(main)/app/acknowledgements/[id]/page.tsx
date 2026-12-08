import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/payroll/forms";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACK_STATUS_LABELS } from "@/lib/acknowledgements";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { ackDocumentDetail } from "@/server/acknowledgements";
import { publishVersionAction, setAckActiveAction } from "../actions";
import { DownloadButton } from "@/components/download-button";

export const metadata = { title: "Document de luat la cunoștință" };

const when = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

export default async function AckDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const viewer = await requireCompanyRole(["hr"]);
  const d = await ackDocumentDetail(await leaveActorOf(viewer), id);
  if (!d) notFound();
  const filter = (await searchParams).show;
  const rows = filter === "pending" ? d.rows.filter((r) => r.status !== "confirmed") : d.rows;
  const confirmed = d.rows.filter((r) => r.status === "confirmed").length;
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title={d.title}
        description={`${d.kindLabel} · versiunea ${d.currentVersion} · ${d.pageCount} pagini · ${d.departments.length ? `pentru: ${d.departments.map((x) => x.name).join(", ")}` : "pentru toți angajații activi"}`}
        actions={
          <Link href="/app/acknowledgements" className="text-sm text-primary hover:underline">
            Toate documentele
          </Link>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              Confirmări: {confirmed} din {d.rows.length}
            </CardTitle>
            <CardDescription>
              <Link href={`/app/acknowledgements/${d.id}`} className={filter ? "text-primary hover:underline" : "font-medium"}>
                Toți
              </Link>{" "}
              ·{" "}
              <Link href={`/app/acknowledgements/${d.id}?show=pending`} className={filter ? "font-medium" : "text-primary hover:underline"}>
                Doar cine nu a confirmat
              </Link>
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Angajat</TableHead>
                  <TableHead>Departament</TableHead>
                  <TableHead>Stare</TableHead>
                  <TableHead>Ultima confirmare</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.personId}>
                    <TableCell>
                      <Link href={`/app/employees/${r.personId}`} className="hover:underline">
                        {r.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">{r.departmentNames.join(", ") || "–"}</TableCell>
                    <TableCell>
                      <Badge variant={r.status === "confirmed" ? "success" : r.status === "outdated" ? "warning" : "outline"}>{ACK_STATUS_LABELS[r.status]}</Badge>
                    </TableCell>
                    <TableCell className="text-sm">{r.last ? `v${r.last.version} · ${when.format(r.last.acknowledgedAt)} · ${r.last.secondsSpent} s` : "–"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <div className="grid content-start gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Versiuni</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {d.versions.map((v) => (
                <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-0 last:pb-0">
                  <p>
                    <span className="font-medium">v{v.version}</span> · {when.format(v.publishedAt)} · {v.publishedByName} · {v.pageKeys.length} pagini
                    {v.note ? <span className="block text-muted-foreground">{v.note}</span> : null}
                  </p>
                  <DownloadButton href={`/app/acknowledgements/${d.id}/pdf?v=${v.id}`}>Descarcă PDF v{v.version}</DownloadButton>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Versiune nouă</CardTitle>
              <CardDescription>Toți angajații vizați vor trebui să confirme din nou.</CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={publishVersionAction.bind(null, d.id)} submit="Publică versiunea nouă" variant="outline" pendingText="Se pregătesc paginile…" encType="multipart/form-data">
                <div className="grid gap-1.5">
                  <Label htmlFor="v-note">Ce s-a schimbat</Label>
                  <Input id="v-note" name="note" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="v-file">Fișierul (PDF sau .docx) *</Label>
                  <Input id="v-file" name="file" type="file" accept=".pdf,.docx" required />
                </div>
              </ActionForm>
            </CardContent>
          </Card>
          <ActionButton action={setAckActiveAction.bind(null, d.id, !d.isActive)} variant="ghost" confirm={d.isActive ? "Retrageți documentul? Angajații nu îl mai văd; confirmările rămân." : undefined}>
            {d.isActive ? "Retrage documentul" : "Publică din nou"}
          </ActionButton>
        </div>
      </div>
    </div>
  );
}
