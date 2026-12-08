import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { DownloadButton } from "@/components/download-button";
import { ActionForm } from "@/components/payroll/forms";
import { RequestHistory, RequestStatusBadge, when } from "@/components/payroll/request-ui";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatRo } from "@/lib/dates";
import { ROUTE_LABELS } from "@/lib/payroll";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { requestDetail } from "@/server/document-requests";
import { signedFileUrl } from "@/server/documents";
import { finalizeRequestAction, generateCertificateAction, rejectRequestAction, requestStepAction, returnRequestAction } from "@/app/(main)/payroll-actions";

export const metadata = { title: "Solicitare" };

const GENERATABLE = ["certificate_employee", "certificate_seniority", "certificate_contributions"];

/** One document request, with the next step for HR (SPEC §6.13). */
export default async function RequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireCompanyRole(["hr"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const r = await requestDetail({ audit: await auditActor(viewer), companyId: viewer.companyId, role: "hr" }, id);
  if (!r) notFound();
  const gen = r.generated[0];
  const canGenerate = r.status === "to_sign" && r.templateCode && GENERATABLE.includes(r.templateCode) && !gen;
  const hasEntry = Boolean(gen); // a generated certificate is registered at generation time

  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title={r.typeName}
        description={`${r.name}, marca ${r.employeeNo}${r.jobTitle ? `, ${r.jobTitle}` : ""} · ${ROUTE_LABELS[r.route]}`}
        actions={
          <Link href="/app/requests" className="text-sm text-primary hover:underline">
            Toate solicitările
          </Link>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              Cererea angajatului <RequestStatusBadge status={r.status} />
            </CardTitle>
            <CardDescription>Trimisă la {when.format(r.createdAt)}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            <p>Scop: {r.purpose || "–"}</p>
            {r.periodFrom || r.periodTo ? (
              <p>
                Perioada: {r.periodFrom ? formatRo(r.periodFrom) : "…"} – {r.periodTo ? formatRo(r.periodTo) : "…"}
              </p>
            ) : null}
            <p>Exemplare: {r.copies}</p>
            {r.note ? <p className="whitespace-pre-line">Observații: {r.note}</p> : null}
            {r.registerNo ? (
              <p className="font-medium">
                Înregistrată cu nr. {r.registerNo} din {r.registerDate ? formatRo(r.registerDate) : ""}
              </p>
            ) : null}
            {r.providerFileName ? (
              <div className="mt-2 grid gap-1.5">
                <p>Documentul furnizorului: {r.providerFileName}</p>
                <div>
                  <DownloadButton href={`/app/requests/${r.id}/file`}>Descarcă documentul furnizorului</DownloadButton>
                </div>
              </div>
            ) : null}
            {gen ? (
              <div className="mt-2 grid gap-1.5">
                <p>Generat din model: {gen.title}</p>
                <div className="flex flex-wrap gap-2">
                  <DownloadButton href={`/app/documents/${gen.id}/docx`}>Descarcă Word</DownloadButton>
                  <DownloadButton href={`/app/documents/${gen.id}/pdf`}>Descarcă PDF</DownloadButton>
                  <DownloadButton href={`/app/documents/${gen.id}/print`} icon="print" newTab>
                    Printează
                  </DownloadButton>
                </div>
              </div>
            ) : null}
            {r.finalDocumentId ? (
              <div className="mt-2 grid gap-1.5">
                <p>Documentul final, semnat (publicat angajatului)</p>
                <div>
                  <DownloadButton href={signedFileUrl(r.finalDocumentId, viewer.user.id)}>Descarcă documentul semnat</DownloadButton>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Pasul următor</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {r.status === "new" ? (
              <>
                <p className="text-sm">
                  {r.route === "outsourcing" ? "La validare, solicitarea merge la furnizorul payroll, care pregătește documentul." : "La validare, generați adeverința din model, o semnați și încărcați scanul."}
                </p>
                <ActionButton action={requestStepAction.bind(null, r.id, "validate")} variant="secondary">
                  {r.route === "outsourcing" ? "Validează și trimite la furnizor" : "Validează"}
                </ActionButton>
                <ActionForm action={rejectRequestAction.bind(null, r.id)} submit="Respinge" variant="outline">
                  <Label htmlFor="rej-msg">Motivul respingerii (îl vede angajatul) *</Label>
                  <Textarea id="rej-msg" name="message" rows={2} />
                </ActionForm>
              </>
            ) : null}
            {r.status === "at_provider" ? <p className="text-sm text-muted-foreground">Furnizorul payroll pregătește documentul. Îi puteți scrie mai jos.</p> : null}
            {r.status === "to_check" ? (
              <>
                <p className="text-sm">Verificați documentul încărcat de furnizor. Dacă este corect, treceți la înregistrare și semnare.</p>
                <ActionButton action={requestStepAction.bind(null, r.id, "accept")} variant="secondary">
                  Documentul este corect
                </ActionButton>
                <ActionForm action={returnRequestAction.bind(null, r.id)} submit="Returnează furnizorului" variant="outline">
                  <Label htmlFor="ret-msg">Ce trebuie corectat *</Label>
                  <Textarea id="ret-msg" name="message" rows={2} />
                </ActionForm>
              </>
            ) : null}
            {canGenerate ? (
              <ActionForm action={generateCertificateAction.bind(null, r.id, r.contractId, r.templateCode!)} submit="Generează adeverința" pendingText="Se generează…">
                <p className="text-sm">1. Generați adeverința din model; primește numărul din registrul de adeverințe.</p>
                <div className="grid gap-1.5">
                  <Label htmlFor="gen-no">Număr în registrul de adeverințe</Label>
                  <Input id="gen-no" name="registerNumber" type="number" min={1} defaultValue={r.nextNumber ?? undefined} className="w-36" />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="confirmDuplicate" /> Confirm numărul, chiar dacă există deja
                </label>
              </ActionForm>
            ) : null}
            {r.status === "to_sign" && (gen || r.providerFileName) ? (
              <div className="grid gap-2 rounded-md border bg-muted/40 p-3">
                <p className="text-sm font-medium">Documentul de semnat</p>
                <div className="flex flex-wrap gap-2">
                  {gen ? (
                    <>
                      <DownloadButton href={`/app/documents/${gen.id}/docx`} primary>
                        Descarcă Word
                      </DownloadButton>
                      <DownloadButton href={`/app/documents/${gen.id}/pdf`}>Descarcă PDF</DownloadButton>
                      <DownloadButton href={`/app/documents/${gen.id}/print`} icon="print" newTab>
                        Printează
                      </DownloadButton>
                    </>
                  ) : (
                    <DownloadButton href={`/app/requests/${r.id}/file`} primary>
                      Descarcă documentul furnizorului
                    </DownloadButton>
                  )}
                </div>
              </div>
            ) : null}
            {r.status === "to_check" && r.providerFileName ? (
              <div>
                <DownloadButton href={`/app/requests/${r.id}/file`} primary>
                  Descarcă documentul de verificat
                </DownloadButton>
              </div>
            ) : null}
            {r.status === "to_sign" ? (
              <ActionForm action={finalizeRequestAction.bind(null, r.id)} submit="Finalizează și publică" pendingText="Se încarcă…">
                <p className="text-sm">{canGenerate ? "2. " : ""}Semnați, ștampilați și scanați documentul, apoi încărcați scanul. Angajatul îl vede imediat în contul lui.</p>
                {!hasEntry ? (
                  <>
                    <div className="grid gap-1.5">
                      <Label htmlFor="fin-no">Număr în registrul de adeverințe *</Label>
                      <Input id="fin-no" name="registerNumber" type="number" min={1} defaultValue={r.nextNumber ?? undefined} className="w-36" />
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="confirmDuplicate" /> Confirm numărul, chiar dacă există deja
                    </label>
                  </>
                ) : null}
                <div className="grid gap-1.5">
                  <Label htmlFor="fin-file">Documentul semnat (PDF sau imagine) *</Label>
                  <Input id="fin-file" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" required />
                </div>
              </ActionForm>
            ) : null}
            {r.status === "done" ? <Alert variant="success">Solicitarea este finalizată; documentul este în contul angajatului.</Alert> : null}
            {r.status === "rejected" || r.status === "cancelled" ? <p className="text-sm text-muted-foreground">Solicitarea este închisă.</p> : null}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Istoric și mesaje</CardTitle>
          {r.route === "outsourcing" ? <CardDescription>Mesajele sunt vizibile și furnizorului payroll.</CardDescription> : null}
        </CardHeader>
        <CardContent>
          <RequestHistory events={r.events} scope={r.route === "outsourcing" ? { kind: "hr" } : undefined} requestId={r.id} />
        </CardContent>
      </Card>
    </div>
  );
}
