import { Download } from "lucide-react";
import { CorrectionForm } from "@/components/leave/leave-actions";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRo } from "@/lib/dates";
import { CONTRACT_STATUS_LABELS, DURATION_LABELS, fullName, NORM_LABELS, WORK_MODE_LABELS } from "@/lib/personnel-labels";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { listCorrections } from "@/server/leave";
import { myProfile } from "@/server/self-service";
import { myCelebrationsConsent } from "@/server/celebrations";
import { ActionButton } from "@/components/action-button";
import { celebrationsConsentAction } from "./actions";

export const metadata = { title: "Profilul meu" };

const d = (v: string | null | undefined) => (v ? formatRo(v) : "—");
const time = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeZone: "Europe/Bucharest" });

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Read-only profile; changes are asked from HR (SPEC §6.9). */
export default async function MyProfilePage() {
  const viewer = await requireCompanyRole(["employee"]);
  const actor = await leaveActorOf(viewer);
  const [{ person: p, contracts, managers, dependents }, corrections, consent] = await Promise.all([myProfile(actor), listCorrections(actor, { personId: viewer.personId! }), myCelebrationsConsent(actor)]);
  const managerName = (id: string | null) => {
    const m = managers.find((x) => x.id === id);
    return m ? fullName(m) : "—";
  };
  return (
    <>
      <PageHeader
        title={fullName(p)}
        description="Datele dumneavoastră din evidența de personal. Dacă ceva nu este corect, cereți corectarea de la HR."
        actions={
          <a href="/app/me/export" className={buttonVariants({ variant: "outline" })}>
            <Download className="size-4" /> Descarcă datele mele
          </a>
        }
      />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Date personale</CardTitle>
          </CardHeader>
          <CardContent>
            <Facts
              items={[
                ["CNP", p.cnp],
                ["Data nașterii", d(p.birthDate)],
                ["Cetățenie", p.citizenship],
                ["Act de identitate", [p.idDocType, p.idSeries, p.idNumber].filter(Boolean).join(" ")],
                ["Valabil până la", d(p.idExpiresOn)],
                ["Domiciliu", p.domicileAddress],
                ["Reședință", p.residenceAddress],
                ["Email personal", p.personalEmail],
                ["Telefon personal", p.personalPhone],
                ["Contact de urgență", [p.emergencyContactName, p.emergencyContactPhone].filter(Boolean).join(" · ")],
                ["Studii", [p.educationLevel, p.educationSpecialization].filter(Boolean).join(", ")],
                ["IBAN", p.iban ? `${p.iban}${p.bankName ? ` (${p.bankName})` : ""}` : null],
              ]}
            />
          </CardContent>
        </Card>
        {contracts.map(({ c, departmentName }) => (
          <Card key={c.id}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                Contract nr. {c.number} din {formatRo(c.signedOn)} <Badge variant={c.status === "active" ? "success" : "secondary"}>{CONTRACT_STATUS_LABELS[c.status]}</Badge>
              </CardTitle>
              <CardDescription>Marca {c.employeeNo}</CardDescription>
            </CardHeader>
            <CardContent>
              <Facts
                items={[
                  ["Funcția", c.jobTitle],
                  ["Cod COR", c.corCode],
                  ["Durata", c.durationType === "fixed" ? `${DURATION_LABELS.fixed}, până la ${d(c.endDate)}` : DURATION_LABELS.indefinite],
                  ["Data începerii", d(c.startDate)],
                  ["Norma", `${NORM_LABELS[c.normType]}, ${c.hoursPerDay} ore/zi`],
                  ["Mod de lucru", WORK_MODE_LABELS[c.workMode]],
                  ["Departament", departmentName],
                  ["Manager", managerName(c.managerPersonId)],
                  ["Zile de concediu de odihnă pe an", c.annualLeaveDays],
                  ["Sfârșitul perioadei de probă", d(c.probationEndDate)],
                ]}
              />
            </CardContent>
          </Card>
        ))}
        {dependents.length ? (
          <Card>
            <CardHeader>
              <CardTitle>Persoane în întreținere</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-1 text-sm">
                {dependents.map((x) => (
                  <li key={x.id}>
                    {x.name} – {x.relation}, din {d(x.fromDate)}
                    {x.toDate ? ` până la ${d(x.toDate)}` : ""}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>Zi de naștere și aniversare în firmă</CardTitle>
            <CardDescription>
              {consent
                ? "Colegii văd ziua și luna nașterii (fără an) și câți ani aveți în firmă, cu câteva zile înainte. Puteți retrage acordul oricând."
                : "Dacă sunteți de acord, colegii vor vedea ziua și luna nașterii (fără an) și câți ani aveți în firmă. Fără acord, nu apar nicăieri."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionButton action={celebrationsConsentAction.bind(null, !consent)} variant={consent ? "outline" : "default"}>
              {consent ? "Retrag acordul" : "Sunt de acord"}
            </ActionButton>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Cer corectarea unor date</CardTitle>
            <CardDescription>HR verifică și actualizează datele; primiți răspunsul aici.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <CorrectionForm />
            {corrections.length ? (
              <ul className="grid gap-2 text-sm">
                {corrections.map((c) => (
                  <li key={c.id} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-muted-foreground">{time.format(c.createdAt)}</span>
                      <Badge variant={c.status === "open" ? "warning" : c.status === "resolved" ? "success" : "secondary"}>{c.status === "open" ? "În lucru la HR" : c.status === "resolved" ? "Rezolvată" : "Respinsă"}</Badge>
                    </div>
                    <p className="mt-1 whitespace-pre-line">{c.message}</p>
                    {c.response ? <p className="mt-1 text-muted-foreground">Răspuns HR: {c.response}</p> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
