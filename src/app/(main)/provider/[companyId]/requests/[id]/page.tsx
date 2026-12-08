import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/payroll/forms";
import { RequestHistory, RequestStatusBadge } from "@/components/payroll/request-ui";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatRo } from "@/lib/dates";
import { auditActor, requireProviderClient } from "@/lib/viewer";
import { requestDetail } from "@/server/document-requests";
import { providerUploadAction } from "@/app/(main)/payroll-actions";
import { DownloadButton } from "@/components/download-button";

export const metadata = { title: "Solicitare" };

export default async function ProviderRequestPage({ params }: { params: Promise<{ companyId: string; id: string }> }) {
  const { companyId, id } = await params;
  const viewer = await requireProviderClient(companyId);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const r = await requestDetail({ audit: await auditActor(viewer), companyId, role: "provider" }, id);
  if (!r) notFound();
  const base = `/provider/${companyId}`;
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title={r.typeName}
        description={`${r.name}, marca ${r.employeeNo}${r.jobTitle ? `, ${r.jobTitle}` : ""}`}
        actions={
          <Link href={`${base}/requests`} className="text-sm text-primary hover:underline">
            Toate solicitările
          </Link>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              Detalii <RequestStatusBadge status={r.status} />
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {r.purpose ? <p>Scop: {r.purpose}</p> : null}
            {r.periodFrom || r.periodTo ? (
              <p>
                Perioada: {r.periodFrom ? formatRo(r.periodFrom) : "…"} – {r.periodTo ? formatRo(r.periodTo) : "…"}
              </p>
            ) : null}
            <p>Exemplare: {r.copies}</p>
            {r.note ? <p className="whitespace-pre-line">Observații: {r.note}</p> : null}
            {r.providerFileName ? (
              <div className="mt-2 grid gap-1.5">
                <p>Document încărcat: {r.providerFileName}</p>
                <div>
                  <DownloadButton href={`${base}/requests/${r.id}/file`}>Descarcă documentul</DownloadButton>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
        {r.status === "at_provider" ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Încărcați documentul pregătit</CardTitle>
            </CardHeader>
            <CardContent>
              <ActionForm action={providerUploadAction.bind(null, companyId, r.id)} submit="Trimite la HR" pendingText="Se încarcă…">
                <Label htmlFor="prov-file">Fișier (PDF, DOCX)</Label>
                <Input id="prov-file" name="file" type="file" accept=".pdf,.docx,.doc" required />
              </ActionForm>
            </CardContent>
          </Card>
        ) : null}
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Istoric și mesaje</CardTitle>
        </CardHeader>
        <CardContent>
          <RequestHistory events={r.events} scope={{ kind: "provider", companyId }} requestId={r.id} />
        </CardContent>
      </Card>
    </div>
  );
}
