import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import { TERMINATION_CATEGORY_LABELS, terminationBasis } from "@/lib/employment-events";
import { fullName } from "@/lib/personnel-labels";
import { requireCompanyRole } from "@/lib/viewer";
import { eventsOfPerson, terminationDefaults } from "@/server/employment-events";
import { personBalances } from "@/server/leave";
import { todayIso } from "@/server/personnel";
import { cancelTerminationAction } from "../../../../actions";
import { loadContract } from "../../../contract-page";
import { LiquidationForm } from "./liquidation-form";
import { TerminateForm } from "./terminate-form";

export default async function TerminatePage({ params, searchParams }: { params: Promise<{ id: string; cid: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const { id, cid } = await params;
  const sp = await searchParams;
  const { employee, contract } = await loadContract(viewer.companyId, id, cid);
  const { terminations } = await eventsOfPerson(viewer.companyId, [cid]);
  const t = terminations[0];
  const today = todayIso();
  const gen = (code: string) => `/app/employees/${id}/documents/new?code=${code}&c=${cid}&t=${t?.id}`;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Încetare contract"
        description={
          <>
            <Link href={`/app/employees/${id}?tab=contract&c=${cid}`} className="underline">
              {fullName(employee.person)}
            </Link>{" "}
            · contract nr. {contract.number} din {formatRo(contract.signedOn)}, marca {contract.employeeNo}
          </>
        }
      />
      {sp.saved ? <Alert variant="success" className="mb-4">Încetarea a fost înregistrată.</Alert> : null}
      {t ? (
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                {terminationBasis(t.basisCode)?.code === "other" ? "Încetare" : terminationBasis(t.basisCode)?.label} – data încetării {formatRo(t.terminationDate)}
              </CardTitle>
              <CardDescription>
                Ultima zi lucrată: {formatRo(t.lastWorkedDay)} · {TERMINATION_CATEGORY_LABELS[t.category]} ·{" "}
                {t.appliedAt ? "contract încetat, contul angajatului dezactivat" : "contractul încetează automat la data încetării"}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 text-sm">
              <p>Temei: {t.legalBasis}</p>
              {t.requestNo || t.requestDate ? (
                <p>
                  Cerere / notificare nr. {t.requestNo ?? "—"}
                  {t.requestDate ? ` din ${formatRo(t.requestDate)}` : ""}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Link href={gen("termination")} className={buttonVariants()}>
                  Generează dispoziția de încetare
                </Link>
                <Link href={gen("liquidation")} className={buttonVariants({ variant: "outline" })}>
                  Generează nota de lichidare
                </Link>
                {terminationBasis(t.basisCode)?.probation === "employer" ? (
                  <Link href={gen("probation_notice")} className={buttonVariants({ variant: "outline" })}>
                    Generează notificarea (perioadă de probă)
                  </Link>
                ) : null}
              </div>
              <div>
                <ActionButton
                  action={cancelTerminationAction.bind(null, id, cid, t.id)}
                  confirm="Anulați încetarea? Contractul redevine activ. Documentele deja generate rămân în jurnal."
                  variant="ghost"
                >
                  Anulează încetarea (introdusă greșit)
                </ActionButton>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Lichidare</CardTitle>
              <CardDescription>
                Valorile intră automat în nota de lichidare. Zilele de concediu au fost preluate la înregistrarea încetării din concediile aprobate; le puteți corecta aici.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <LiquidationForm personId={id} terminationId={t.id} values={t} />
            </CardContent>
          </Card>
        </div>
      ) : contract.status === "terminated" ? (
        <Alert>Contractul este încetat.</Alert>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <TerminateFormLoader companyId={viewer.companyId} personId={id} contractId={cid} today={today} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

async function TerminateFormLoader({ companyId, personId, contractId, today }: { companyId: string; personId: string; contractId: string; today: string }) {
  const year = Number(today.slice(0, 4));
  const [defaults, balances] = await Promise.all([terminationDefaults(companyId, contractId, today), personBalances(companyId, personId, year, today)]);
  if (!defaults) return null;
  const c = defaults.contract;
  // Leave already in the platform for the year of termination (approved requests), so HR does not retype it.
  const b = balances.find((x) => x.contract.id === contractId);
  const daysOf = (code: string) => b?.others.filter((o) => o.code === code).reduce((n, o) => n + o.days, 0) ?? 0;
  const leave = { year, carryover: b?.annual.carryover ?? 0, taken: b?.annual.taken ?? 0, planned: b?.annual.planned ?? 0, unpaid: daysOf("CFP"), sick: daysOf("CM") };
  return (
    <TerminateForm
      personId={personId}
      contractId={contractId}
      today={today}
      holidays={defaults.holidays}
      leave={leave}
      contract={{ startDate: c.startDate, annualLeaveDays: c.annualLeaveDays, noticeResignationDays: c.noticeResignationDays, probationEndDate: c.probationEndDate }}
    />
  );
}
