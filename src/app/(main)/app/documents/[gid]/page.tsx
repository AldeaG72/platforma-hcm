import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, FileText, Printer } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import { REGISTER_LABELS } from "@/lib/employment-events";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { signedFileUrl } from "@/server/documents";
import { docxToHtml, generatedDetail, renderGenerated } from "@/server/hr-documents";
import { ageText, GeneratedStatusBadge } from "../status";
import { SignedCopyForm } from "./signed-copy-form";
import { DownloadButton } from "@/components/download-button";

const when = (d: Date) => d.toLocaleString("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short", timeStyle: "short" });

export default async function GeneratedDocumentPage({ params, searchParams }: { params: Promise<{ gid: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const { gid } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(gid)) notFound();
  const g = await generatedDetail(viewer.companyId, gid);
  if (!g) notFound();
  const out = await renderGenerated(await auditActor(viewer), viewer.companyId, gid, { markDownloaded: false });
  const html = out ? await docxToHtml(out.bytes) : "";
  const base = `/app/documents/${gid}`;
  return (
    <div className="max-w-5xl">
      <PageHeader
        title={g.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Link href={`/app/employees/${g.personId}?tab=documents`} className="underline">
              {g.personName}
            </Link>
            <GeneratedStatusBadge status={g.status} />
          </span>
        }
        actions={
          <>
            <a href={`${base}/docx`} className={buttonVariants()}>
              <Download className="size-4" /> Word
            </a>
            <a href={`${base}/pdf`} className={buttonVariants({ variant: "outline" })}>
              <FileText className="size-4" /> PDF
            </a>
            <a href={`${base}/print`} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline" })}>
              <Printer className="size-4" /> Printează
            </a>
          </>
        }
      />
      {sp.created ? (
        <Alert variant="success" className="mb-4">
          Documentul a fost generat. Descărcați-l sau printați-l, iar după semnare încărcați copia scanată.
        </Alert>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <Card className="overflow-hidden">
          <div className="document-preview max-h-[75vh] overflow-auto bg-white p-6 font-serif text-sm leading-relaxed text-black sm:p-10" dangerouslySetInnerHTML={{ __html: html }} />
        </Card>
        <div className="grid content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Jurnal</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-1 text-sm">
              <p>
                Generat {when(g.createdAt)} de {g.createdByName} ({ageText(g.createdAt)})
              </p>
              <p>{g.templateVersion ? `Model: versiunea ${g.templateVersion} a firmei` : "Model: implicit"}</p>
              {g.firstDownloadedAt ? <p>Prima descărcare: {when(g.firstDownloadedAt)}</p> : null}
              {g.signedAt ? <p>Semnat: {when(g.signedAt)}</p> : null}
              {g.registerEntries.map((e) => (
                <p key={`${e.kind}-${e.number}`}>
                  Registrul {REGISTER_LABELS[e.kind]}: nr. {e.number} din {formatRo(e.entryDate)}
                </p>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Copia semnată</CardTitle>
              <CardDescription>Scanul intră în dosarul angajatului, la categoria documentului.</CardDescription>
            </CardHeader>
            <CardContent>
              {g.signedDocumentId ? (
                <div className="flex flex-wrap gap-2">
                  <DownloadButton href={`${signedFileUrl(g.signedDocumentId, viewer.user.id)}&view=1`} icon="view" newTab>
                    Deschide copia semnată
                  </DownloadButton>
                  <DownloadButton href={signedFileUrl(g.signedDocumentId, viewer.user.id)}>Descarcă copia semnată</DownloadButton>
                </div>
              ) : g.status === "signed" ? (
                <p className="text-sm text-muted-foreground">Copia semnată a fost ștearsă din dosar.</p>
              ) : (
                <SignedCopyForm generatedId={gid} />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
