import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { REGISTER_LABELS, type RegisterKind } from "@/lib/employment-events";
import { isTemplateCode, TEMPLATES, type TemplateCode } from "@/lib/template-catalog";
import { requireCompanyRole } from "@/lib/viewer";
import { prepareDocument } from "@/server/hr-documents";
import { registerOverview } from "@/server/registers";
import { GenerateForm } from "./generate-form";

const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/.test(v) ? v : undefined);

/** Register proposed for each document (addenda never use registers – SPEC §6.7). */
const DEFAULT_REGISTER: Partial<Record<TemplateCode, RegisterKind>> = {
  contract: "contracts",
  suspension: "outgoing",
  resumption: "outgoing",
  termination: "outgoing",
  probation_notice: "outgoing",
  leave_request: "incoming",
  leave_paternal: "incoming",
  leave_marriage_own: "incoming",
  leave_marriage_child: "incoming",
  leave_death: "incoming",
  leave_blood: "incoming",
};

export default async function GenerateDocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const { id } = await params;
  const sp = await searchParams;
  const code = sp.code ?? "";
  const contractId = uuid(sp.c);
  if (!uuid(id) || !contractId || !isTemplateCode(code) || TEMPLATES[code].stage > 4) notFound();
  const source = {
    code,
    contractId,
    addendumNo: sp.aa && /^\d{1,4}$/.test(sp.aa) ? Number(sp.aa) : undefined,
    suspensionId: uuid(sp.s),
    terminationId: uuid(sp.t),
    leaveRequestId: uuid(sp.l),
  };
  const [prep, registers] = await Promise.all([prepareDocument(viewer.companyId, source), registerOverview(viewer.companyId)]);
  if (!prep || prep.personId !== id) notFound();
  const back = source.leaveRequestId ? `/app/leave/${source.leaveRequestId}` : `/app/employees/${id}?tab=contract&c=${contractId}`;
  const suggested = Object.fromEntries(registers.map((r) => [r.kind, r.suggested]));
  const contractNo = code === "contract" && /^\d+$/.test(String(prep.data.cim_numar)) ? Number(prep.data.cim_numar) : null;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={prep.title}
        description={
          <>
            <Link href={back} className="underline">
              {prep.personName}
            </Link>{" "}
            · model: {TEMPLATES[code].title}
          </>
        }
      />
      {prep.missing.length ? (
        <Alert variant="destructive" className="mb-4">
          <p className="font-medium">Lipsesc date obligatorii pentru acest model:</p>
          <ul className="mt-1 list-disc pl-5">
            {prep.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm">
            Completați-le în{" "}
            <Link href={`/app/employees/${id}`} className="underline">
              fișa angajatului
            </Link>{" "}
            sau în{" "}
            <Link href="/app/settings" className="underline">
              setările firmei
            </Link>
            , apoi reveniți.
          </p>
        </Alert>
      ) : null}
      {prep.warnings.map((w) => (
        <Alert key={w} variant="warning" className="mb-4">
          {w}
        </Alert>
      ))}
      {!prep.missing.length ? (
        <Card>
          <CardContent className="pt-6">
            <GenerateForm
              source={source}
              manual={prep.manual}
              registers={Object.entries(REGISTER_LABELS).map(([value, label]) => ({ value, label }))}
              suggested={suggested}
              defaultRegister={DEFAULT_REGISTER[code] ?? ""}
              defaultNumber={contractNo}
            />
          </CardContent>
        </Card>
      ) : null}
      <p className="mt-4 text-xs text-muted-foreground">
        Fișierul nu se salvează pe server: se generează la fiecare descărcare din valorile de mai sus. În jurnal rămân data, autorul, versiunea modelului și valorile folosite.
      </p>
    </div>
  );
}
