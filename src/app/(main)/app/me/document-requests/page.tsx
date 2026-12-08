import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { RequestForm } from "@/components/payroll/forms";
import { RequestStatusBadge, when } from "@/components/payroll/request-ui";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import { auditActor, requireCompanyRole } from "@/lib/viewer";
import { myRequests } from "@/server/document-requests";
import { cancelRequestAction, createRequestAction } from "@/app/(main)/payroll-actions";

export const metadata = { title: "Solicitări de documente" };

const NEXT: Record<string, string> = {
  new: "HR a primit solicitarea.",
  at_provider: "Documentul se pregătește.",
  to_check: "HR verifică documentul.",
  to_sign: "Documentul se înregistrează și se semnează.",
};

/** Employee: ask HR for a certificate or an extract (SPEC §6.13) and follow it. */
export default async function MyDocumentRequestsPage() {
  const viewer = await requireCompanyRole(["employee"]);
  const { requests, types, contracts } = await myRequests({ audit: await auditActor(viewer), companyId: viewer.companyId, role: "employee", personId: viewer.personId });
  return (
    <div className="grid gap-4">
      <PageHeader title="Solicitări de documente" description="Cereți o adeverință sau un extras. Când documentul este gata, îl găsiți la Documente." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Solicitare nouă</CardTitle>
          </CardHeader>
          <CardContent>
            {contracts.length ? (
              <RequestForm
                action={createRequestAction}
                types={types.map((t) => ({ id: t.id, name: t.name, askPurpose: t.askPurpose, askPeriod: t.askPeriod }))}
                contracts={contracts.map((c) => ({ id: c.id, label: `Marca ${c.employeeNo}${c.jobTitle ? ` – ${c.jobTitle}` : ""}` }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Nu aveți un contract activ în această firmă.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Solicitările mele</CardTitle>
          </CardHeader>
          <CardContent>
            {requests.length ? (
              <ul className="grid gap-2">
                {requests.map((r) => (
                  <li key={r.id} className="grid gap-1 rounded-md border p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{r.typeName}</span>
                      <RequestStatusBadge status={r.status} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Trimisă la {when.format(r.createdAt)} · marca {r.employeeNo}
                      {r.purpose ? ` · ${r.purpose}` : ""}
                      {r.periodFrom || r.periodTo ? ` · ${r.periodFrom ? formatRo(r.periodFrom) : "…"} – ${r.periodTo ? formatRo(r.periodTo) : "…"}` : ""}
                    </p>
                    {NEXT[r.status] ? <p>{NEXT[r.status]}</p> : null}
                    {r.status === "rejected" && r.rejectReason ? <p className="text-destructive">Motiv: {r.rejectReason}</p> : null}
                    {r.status === "done" ? (
                      <CardDescription>
                        Gata{r.registerNo ? `, nr. ${r.registerNo}` : ""}.{" "}
                        <Link href="/app/me/documents" className="font-medium text-primary hover:underline">
                          Vezi la Documente
                        </Link>
                      </CardDescription>
                    ) : null}
                    {r.status === "new" ? (
                      <div>
                        <ActionButton action={cancelRequestAction.bind(null, r.id)} variant="ghost" confirm="Anulați solicitarea?">
                          Anulează
                        </ActionButton>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nu ați trimis încă nicio solicitare.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
