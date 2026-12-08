import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Plus } from "lucide-react";
import { ActionButton } from "@/components/action-button";
import { DownloadButton } from "@/components/download-button";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addDays, formatRo } from "@/lib/dates";
import { TERMINATION_CATEGORY_LABELS, terminationBasis } from "@/lib/employment-events";
import {
  CONTRACT_FIELDS,
  CONTRACT_STATUS_LABELS,
  DURATION_LABELS,
  enumLabel,
  formatMoney,
  FUNCTION_TYPE_LABELS,
  fullName,
  GENDER_LABELS,
  NORM_LABELS,
  SCHEDULE_KIND_LABELS,
  WORK_MODE_LABELS,
  type ContractField,
} from "@/lib/personnel-labels";
import { PROBATION_UNIT_LABELS } from "@/lib/probation";
import { cn } from "@/lib/utils";
import { requireCompanyRole } from "@/lib/viewer";
import { signedFileUrl } from "@/server/documents";
import { eventsOfPerson } from "@/server/employment-events";
import { addendaOf, listGenerated, prepareDocument } from "@/server/hr-documents";
import { getEmployee, getLookups, todayIso } from "@/server/personnel";
import { GeneratedStatusBadge } from "../../documents/status";
import { UserStatusBadge } from "@/components/status-badges";
import { AccountForm, CarryoverForm } from "@/components/leave/leave-actions";
import { AnnualBalanceCard, RequestsTable } from "@/components/leave/leave-ui";
import { leaveActorOf } from "@/lib/viewer";
import { personBalances, personRequests } from "@/server/leave";
import { employeeAccount } from "@/server/self-service";
import { resendAccountInvitationAction } from "../../leave/actions";
import { cancelChangeAction, deleteDocumentAction, removeDependentAction } from "../actions";
import { ChangeContractForm, PersonForm } from "../forms";
import { contractOptions } from "../options";
import { DependentForm, ResumeForm, UploadForm } from "./profile-forms";

const TABS = [
  { key: "identity", label: "Identitate" },
  { key: "contract", label: "Contract" },
  { key: "organisation", label: "Organizare" },
  { key: "schedule", label: "Program" },
  { key: "leave", label: "Concedii" },
  { key: "documents", label: "Documente" },
  { key: "history", label: "Istoric" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const d = (v: string | null | undefined) => (v ? formatRo(v) : "—");

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [employee, lookups] = await Promise.all([getEmployee(viewer.companyId, id), getLookups(viewer.companyId)]);
  if (!employee) notFound();
  const { person: p, contracts, changes, dependents, documents, managers, directReports } = employee;
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : "identity";
  const contract = contracts.find((c) => c.id === sp.c) ?? contracts.find((c) => c.status !== "terminated") ?? contracts[0];
  const today = todayIso();
  const [events, generated, addenda] = await Promise.all([
    eventsOfPerson(viewer.companyId, contracts.map((c) => c.id), today),
    listGenerated(viewer.companyId, { personId: id }),
    contract ? addendaOf(viewer.companyId, contract.id) : Promise.resolve([]),
  ]);
  // Leave years: from the first contract's start to next year, never earlier (the selector used to go back forever).
  const thisYear = Number(today.slice(0, 4));
  const firstYear = Math.min(thisYear, ...contracts.map((c) => Number(c.startDate.slice(0, 4))));
  const lastYear = thisYear + 1;
  const askedYear = sp.year && /^\d{4}$/.test(sp.year) ? Number(sp.year) : thisYear;
  const leaveYear = Math.min(lastYear, Math.max(firstYear, askedYear));
  const [balances, leaveRequests, account] = await Promise.all([
    tab === "leave" ? personBalances(viewer.companyId, id, leaveYear, today) : Promise.resolve([]),
    tab === "leave" ? personRequests(await leaveActorOf(viewer), id) : Promise.resolve([]),
    tab === "identity" ? employeeAccount(viewer.companyId, id) : Promise.resolve(null),
  ]);
  // Until the contract document exists, say up front what is still missing for it (audit 2026-12-08:
  // HR used to find out only when pressing "Generează contractul").
  const contractMissing =
    contract && contract.status !== "terminated" && (tab === "identity" || tab === "contract") && !generated.some((g) => g.templateCode === "contract")
      ? await prepareDocument(viewer.companyId, { code: "contract", contractId: contract.id })
          .then((r) => r?.missing ?? [])
          .catch(() => [])
      : [];
  const terminationOf = (contractId: string) => events.terminations.find((t) => t.contractId === contractId);
  const gen = (code: string, extra = "") => `${"/app/employees/" + id}/documents/new?code=${code}&c=${contract?.id}${extra}`;

  const names: Record<string, Map<string, string>> = {
    departmentId: new Map(lookups.departments.map((x) => [x.id, x.name])),
    teamId: new Map(lookups.teams.map((x) => [x.id, x.name])),
    workPointId: new Map(lookups.workPoints.map((x) => [x.id, x.name])),
    costCenterId: new Map(lookups.costCenters.map((x) => [x.id, `${x.code} – ${x.name}`])),
    workScheduleId: new Map(lookups.schedules.map((x) => [x.id, x.name])),
    managerPersonId: new Map([...lookups.managers.map((m) => [m.id, m.name] as const), ...managers.map((m) => [m.id, fullName(m)] as const)]),
  };
  const show = (field: string, value: string | number | null) => {
    if (value === null || value === undefined || value === "") return "—";
    if (names[field]) return names[field].get(String(value)) ?? "—";
    if (field === "baseSalary" || field === "mealTicketValue") return formatMoney(value);
    if (field === "endDate") return formatRo(String(value));
    return enumLabel(field, String(value)) ?? "—";
  };
  const base = `/app/employees/${id}`;
  const tabHref = (t: string) => `${base}?tab=${t}${contract ? `&c=${contract.id}` : ""}`;

  return (
    <div className="max-w-6xl">
      <PageHeader
        title={fullName(p)}
        leading={<Avatar name={fullName(p)} className="size-14 text-lg" />}
        description={
          <span className="mt-1 flex flex-wrap items-center gap-2">
            {contracts.map((c) => (
              <span key={c.id} className="inline-flex items-center gap-2 rounded-md border bg-card px-2 py-0.5 text-xs text-foreground shadow-xs">
                <span
                  aria-hidden="true"
                  className={cn("size-1.5 rounded-full", c.status === "active" ? "bg-success" : c.status === "suspended" ? "bg-warning" : "bg-muted-foreground")}
                />
                <span className="text-muted-foreground">Marca {c.employeeNo}</span> {c.jobTitle} · {CONTRACT_STATUS_LABELS[c.status]}
              </span>
            ))}
          </span>
        }
        actions={
          <Link href={`${base}/contracts/new`} className={buttonVariants({ variant: "outline" })}>
            <Plus className="size-4" /> Contract nou
          </Link>
        }
      />
      {sp.created ? <Alert variant="success" className="mb-4">Angajatul a fost salvat.</Alert> : null}
      {contractMissing.length ? (
        <Alert className="mb-4">
          Pentru generarea contractului individual de muncă mai lipsesc: {contractMissing.join(", ")}. Completați-le în fișă (tabul Identitate sau Contract) sau în setările firmei.
        </Alert>
      ) : null}

      <nav className="mb-6 flex gap-1 overflow-x-auto border-b" aria-label="Fișa angajatului">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={tabHref(t.key)}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground", tab === t.key && "border-primary font-medium text-primary")}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {contracts.length > 1 && ["contract", "organisation", "schedule", "leave", "history"].includes(tab) ? (
        <div className="mb-4 flex flex-wrap gap-2" aria-label="Contracte">
          {contracts.map((c) => (
            <Link key={c.id} href={`${base}?tab=${tab}&c=${c.id}`} className={buttonVariants({ variant: c.id === contract?.id ? "default" : "outline", size: "sm" })}>
              Contract marca {c.employeeNo}
            </Link>
          ))}
        </div>
      ) : null}

      {tab === "identity" ? (
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Cont de angajat</CardTitle>
              <CardDescription>Cu contul, angajatul cere concedii, își vede soldul, documentele semnate și profilul.</CardDescription>
            </CardHeader>
            <CardContent>
              {account ? (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="font-medium">{account.email}</span>
                  <UserStatusBadge status={account.status} />
                  {account.status === "invited" ? (
                    <ActionButton action={resendAccountInvitationAction.bind(null, id)}>Retrimite invitația</ActionButton>
                  ) : null}
                </div>
              ) : (
                <AccountForm personId={id} defaultEmail={p.workEmail ?? p.personalEmail ?? ""} />
              )}
            </CardContent>
          </Card>
          <PersonForm personId={id} defaults={p as unknown as Record<string, string | null>} />
          <Card>
            <CardHeader>
              <CardTitle>Persoane în întreținere</CardTitle>
              <CardDescription>Folosite de furnizorul de salarizare la deduceri.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              {dependents.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nume</TableHead>
                      <TableHead>Relație</TableHead>
                      <TableHead className="hidden sm:table-cell">Perioadă</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dependents.map((x) => (
                      <TableRow key={x.id}>
                        <TableCell>{x.name}</TableCell>
                        <TableCell>{x.relation}</TableCell>
                        <TableCell className="hidden sm:table-cell">
                          {d(x.fromDate)} – {x.toDate ? d(x.toDate) : "prezent"}
                        </TableCell>
                        <TableCell className="text-right">
                          <ActionButton action={removeDependentAction.bind(null, id, x.id)} confirm={`Ștergeți ${x.name} din lista persoanelor în întreținere?`}>
                            Șterge
                          </ActionButton>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-sm text-muted-foreground">Nu sunt persoane în întreținere.</p>
              )}
              <DependentForm personId={id} />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {!contract && tab !== "identity" && tab !== "documents" ? <Alert>Persoana nu are încă un contract.</Alert> : null}

      {tab === "contract" && contract ? (
        <div className="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                Contract nr. {contract.number} din {d(contract.signedOn)}
              </CardTitle>
              <CardDescription>
                Marca {contract.employeeNo} · {CONTRACT_STATUS_LABELS[contract.status]}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Facts
                items={[
                  ["Data începerii", d(contract.startDate)],
                  ["Durata", DURATION_LABELS[contract.durationType]],
                  ...(contract.durationType === "fixed" ? ([["Data de final", d(contract.endDate)], ["Temei", contract.fixedTermReason]] as [string, React.ReactNode][]) : []),
                  ["Funcție", `${contract.jobTitle} (COR ${contract.corCode})`],
                  ["Tip funcție", FUNCTION_TYPE_LABELS[contract.functionType]],
                  ["Salariu de bază brut", formatMoney(contract.baseSalary)],
                  ["Tichet de masă", formatMoney(contract.mealTicketValue)],
                  ["Zile CO pe an", contract.annualLeaveDays],
                  ["Preaviz demisie / concediere", `${contract.noticeResignationDays} / ${contract.noticeDismissalDays} zile lucrătoare`],
                  [
                    "Perioadă de probă",
                    contract.probationDays
                      ? `${contract.probationDays} ${PROBATION_UNIT_LABELS[contract.probationUnit]}, până la ${d(contract.probationEndDate)}${contract.probationEndDate && contract.probationEndDate >= today ? " (în desfășurare)" : ""}`
                      : "Fără probă",
                  ],
                ]}
              />
            </CardContent>
          </Card>
          {contract.status !== "terminated" ? (
            <details className="group rounded-lg border p-4" open={Boolean(sp.edit)}>
              <summary className="cursor-pointer font-medium">Modifică contractul (cu dată de aplicare)</summary>
              <div className="mt-4">
                <ChangeContractForm
                  personId={id}
                  contractId={contract.id}
                  options={contractOptions(lookups, { excludePersonId: id, keep: [contract.departmentId, contract.teamId, contract.workPointId, contract.costCenterId, contract.workScheduleId] })}
                  defaults={contract as unknown as Record<string, string | number | null>}
                />
              </div>
            </details>
          ) : null}
          <ContractEvents
            personId={id}
            contract={contract}
            suspensions={events.suspensions.filter((s) => s.contractId === contract.id)}
            termination={terminationOf(contract.id)}
            previous={contracts.filter((c) => c.id !== contract.id && c.status === "terminated").map((c) => ({ contract: c, termination: terminationOf(c.id) }))}
            addenda={addenda}
            gen={gen}
            today={today}
            suspended={Boolean(sp.suspended)}
          />
        </div>
      ) : null}

      {tab === "organisation" && contract ? (
        <div className="grid gap-6">
          <Card>
            <CardContent className="pt-6">
              <Facts
                items={[
                  ["Departament", show("departmentId", contract.departmentId)],
                  ["Echipă", show("teamId", contract.teamId)],
                  ["Centru de cost", show("costCenterId", contract.costCenterId)],
                  ["Punct de lucru", show("workPointId", contract.workPointId)],
                  [
                    "Manager",
                    contract.managerPersonId ? (
                      <Link href={`/app/employees/${contract.managerPersonId}`} className="underline">
                        {show("managerPersonId", contract.managerPersonId)}
                      </Link>
                    ) : (
                      "— (cererile merg direct la HR)"
                    ),
                  ],
                  ["Email / telefon de serviciu", [p.workEmail, p.workPhone].filter(Boolean).join(" · ") || "—"],
                ]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Subordonați direcți</CardTitle>
            </CardHeader>
            <CardContent>
              {directReports.length ? (
                <ul className="grid gap-1 text-sm">
                  {directReports.map((r) => (
                    <li key={r.id}>
                      <Link href={`/app/employees/${r.id}`} className="hover:underline">
                        {fullName(r)}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nu are subordonați.</p>
              )}
              <Link href="/app/org-chart" className="mt-3 inline-block text-sm underline">
                Vezi organigrama
              </Link>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "schedule" && contract ? (
        <Card>
          <CardContent className="pt-6">
            <Facts
              items={[
                ["Normă", `${NORM_LABELS[contract.normType]} (${contract.hoursPerDay} ore/zi)`],
                ["Program de lucru", show("workScheduleId", contract.workScheduleId)],
                ["Tip program", (() => {
                  const s = lookups.schedules.find((x) => x.id === contract.workScheduleId);
                  return s ? SCHEDULE_KIND_LABELS[s.kind] : "—";
                })()],
                ["Mod de lucru", WORK_MODE_LABELS[contract.workMode]],
              ]}
            />
            {contract.workScheduleId ? (
              <p className="mt-4 text-xs text-muted-foreground">Pontajul și condica se calculează după acest program.</p>
            ) : (
              <p className="mt-4 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-warning-text">
                Contractul nu are program de lucru. Pontajul îl calculează implicit luni–vineri, {contract.hoursPerDay} ore/zi, iar contractul nu se poate genera.
                Alegeți programul din tabul <Link href={tabHref("contract")} className="underline">Contract</Link> („Modifică contractul”).
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "leave" ? (
        <div className="grid gap-6">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>Anul:</span>
            {[leaveYear - 1, leaveYear, leaveYear + 1].filter((y) => y >= firstYear && y <= lastYear).map((y) => (
              <Link key={y} href={`${base}?tab=leave&year=${y}`} className={cn("rounded-md border px-2 py-1", y === leaveYear && "border-primary font-medium text-primary")}>
                {y}
              </Link>
            ))}
            <Link href={`/app/leave/new?person=${id}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "ml-auto")}>
              <Plus className="size-4" /> Înregistrează concediu
            </Link>
          </div>
          {balances.length === 0 ? <Alert>Niciun contract în vigoare în {leaveYear}.</Alert> : null}
          {balances.map((b) => (
            <div key={b.contract.id} className="grid gap-4 lg:grid-cols-[2fr_1fr]">
              <AnnualBalanceCard
                b={b.annual}
                title={`Concediu de odihnă ${leaveYear} · marca ${b.contract.employeeNo} (${b.contract.annualLeaveDays} zile/an)`}
                footer={<CarryoverForm personId={id} contractId={b.contract.id} year={leaveYear} days={b.annual.carryover} expiresOn={b.annual.carryoverSet ? b.annual.carryoverExpiresOn : null} />}
              />
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Alte concedii în {leaveYear}</CardTitle>
                </CardHeader>
                <CardContent className="text-sm">
                  {b.others.length ? (
                    <ul className="grid gap-1">
                      {b.others.map((o) => (
                        <li key={o.name}>
                          {o.name} ({o.code}): <strong>{o.days}</strong> zile
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground">Niciunul.</p>
                  )}
                  {!b.annual.carryoverSet && b.annual.carryover ? <p className="mt-3 text-xs text-muted-foreground">Zilele reportate sunt calculate automat din anul anterior; le puteți corecta.</p> : null}
                </CardContent>
              </Card>
            </div>
          ))}
          <section className="grid gap-2">
            <h2 className="font-medium">Cereri în {leaveYear}</h2>
            <RequestsTable
              rows={leaveRequests.filter((r) => r.startDate.slice(0, 4) <= String(leaveYear) && r.endDate.slice(0, 4) >= String(leaveYear))}
              showPerson={false}
              empty={`Nicio cerere de concediu în ${leaveYear}.`}
            />
          </section>
        </div>
      ) : null}

      {tab === "documents" ? (
        <div className="grid gap-6">
          <UploadForm personId={id} categories={lookups.categories.filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.name }))} />
          {documents.length ? (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Document</TableHead>
                    <TableHead>Categorie</TableHead>
                    <TableHead className="hidden md:table-cell">Expiră</TableHead>
                    <TableHead className="hidden md:table-cell">Încărcat</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {documents.map((doc) => (
                    <TableRow key={doc.id}>
                      <TableCell>
                        <a href={`${signedFileUrl(doc.id, viewer.user.id)}&view=1`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-medium hover:underline">
                          <FileText className="size-4 shrink-0" /> {doc.title}
                        </a>
                        <div className="text-xs text-muted-foreground">
                          {doc.fileName} · {Math.max(1, Math.round(doc.sizeBytes / 1024))} KB
                        </div>
                      </TableCell>
                      <TableCell>{doc.categoryName}</TableCell>
                      <TableCell className="hidden md:table-cell">
                        {doc.expiresOn ? <span className={cn(doc.expiresOn < today && "text-destructive")}>{d(doc.expiresOn)}</span> : "—"}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        {formatRo(doc.createdAt.toISOString().slice(0, 10))}, {doc.uploadedByName}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <DownloadButton href={`${signedFileUrl(doc.id, viewer.user.id)}&view=1`} icon="view" newTab>
                            Deschide
                          </DownloadButton>
                          <DownloadButton href={signedFileUrl(doc.id, viewer.user.id)}>Descarcă</DownloadButton>
                        <ActionButton action={deleteDocumentAction.bind(null, id, doc.id)} confirm={`Ștergeți definitiv „${doc.title}” din dosar?`} variant="ghost">
                          Șterge
                        </ActionButton>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          ) : (
            <p className="text-sm text-muted-foreground">Dosarul este gol.</p>
          )}
          <p className="text-xs text-muted-foreground">Linkurile către documente sunt valabile 5 minute; reîncărcați pagina dacă a expirat unul.</p>
          <Card>
            <CardHeader>
              <CardTitle>Documente generate</CardTitle>
              <CardDescription>Generate din modele (contract, acte adiționale, decizii). Se generează din tabul Contract.</CardDescription>
            </CardHeader>
            <CardContent>
              {generated.length ? (
                <ul className="grid gap-2 text-sm">
                  {generated.map((g) => (
                    <li key={g.id} className="flex flex-wrap items-center gap-2">
                      <Link href={`/app/documents/${g.id}`} className="font-medium hover:underline">
                        {g.title}
                      </Link>
                      <GeneratedStatusBadge status={g.status} />
                      <span className="text-xs text-muted-foreground">{formatRo(g.createdAt.toISOString().slice(0, 10))}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nu a fost generat încă niciun document.</p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "history" && contract ? (
        <Card>
          <CardHeader>
            <CardTitle>Istoric modificări – contract marca {contract.employeeNo}</CardTitle>
            <CardDescription>Angajat din {d(contract.startDate)}. Modificările programate se aplică automat la data lor.</CardDescription>
          </CardHeader>
          <CardContent>
            {changes.filter((c) => c.contractId === contract.id).length === 0 ? (
              <p className="text-sm text-muted-foreground">Nicio modificare de la încheierea contractului.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data aplicării</TableHead>
                    <TableHead>Modificare</TableHead>
                    <TableHead className="hidden sm:table-cell">Act adițional</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {changes
                    .filter((c) => c.contractId === contract.id)
                    .map((ch) => {
                      const label = CONTRACT_FIELDS[ch.field as ContractField]?.label ?? ch.field;
                      const text = `Modificare ${label.toLowerCase()} la ${show(ch.field, ch.newValue)} din ${show(ch.field, ch.oldValue)}${
                        ch.addendumNo ? ` în baza actului adițional AA${ch.addendumNo} din data de ${formatRo(ch.effectiveDate)}` : ""
                      }`;
                      return (
                        <TableRow key={ch.id}>
                          <TableCell className="whitespace-nowrap">
                            {formatRo(ch.effectiveDate)}
                            {ch.status === "scheduled" ? (
                              <Badge variant="warning" className="ml-2">
                                Programată
                              </Badge>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            {text}
                            {ch.reason ? <div className="text-xs text-muted-foreground">Motiv: {ch.reason}</div> : null}
                            <div className="text-xs text-muted-foreground">Introdusă de {ch.createdByName}</div>
                          </TableCell>
                          <TableCell className="hidden sm:table-cell">{ch.addendumNo ? `AA${ch.addendumNo}` : "—"}</TableCell>
                          <TableCell className="text-right">
                            {ch.status === "scheduled" ? (
                              <ActionButton action={cancelChangeAction.bind(null, id, ch.id)} confirm="Anulați această modificare programată?">
                                Anulează
                              </ActionButton>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "identity" ? (
        <p className="mt-4 text-xs text-muted-foreground">
          {p.gender ? `Gen: ${GENDER_LABELS[p.gender]}. ` : ""}Câmpurile marcate „dată sensibilă” nu sunt vizibile managerilor decât dacă le permiteți din Setări firmă → Vizibilitate manageri.
        </p>
      ) : null}
    </div>
  );
}

type ContractRow = Awaited<ReturnType<typeof getEmployee>> extends infer E ? (E extends { contracts: (infer C)[] } ? C : never) : never;
type Events = Awaited<ReturnType<typeof eventsOfPerson>>;

/** Contract tab, stage 3: documents, suspensions, termination and the previous contract of a re-hired person. */
function ContractEvents({
  personId,
  contract,
  suspensions,
  termination,
  previous,
  addenda,
  gen,
  today,
  suspended,
}: {
  personId: string;
  contract: ContractRow;
  suspensions: Events["suspensions"];
  termination: Events["terminations"][number] | undefined;
  previous: { contract: ContractRow; termination: Events["terminations"][number] | undefined }[];
  addenda: Awaited<ReturnType<typeof addendaOf>>;
  gen: (code: string, extra?: string) => string;
  today: string;
  suspended: boolean;
}) {
  const base = `/app/employees/${personId}/contracts/${contract.id}`;
  const basisLabel = (t: { basisCode: string; legalBasis: string }) => {
    const b = terminationBasis(t.basisCode);
    return b && b.code !== "other" ? b.label : t.legalBasis;
  };
  return (
    <>
      {suspended ? <Alert variant="success">Suspendarea a fost înregistrată. Generați decizia de suspendare din lista de mai jos.</Alert> : null}
      {termination ? (
        <Alert variant={contract.status === "terminated" ? "destructive" : "warning"}>
          <p className="font-medium">
            {contract.status === "terminated" ? "Contract încetat" : "Încetare programată"} la {formatRo(termination.terminationDate)} – {basisLabel(termination)} (
            {TERMINATION_CATEGORY_LABELS[termination.category]})
          </p>
          <p className="text-sm">
            Ultima zi lucrată: {formatRo(termination.lastWorkedDay)}.{" "}
            <Link href={`${base}/terminate`} className="underline">
              Documente și lichidare
            </Link>
          </p>
        </Alert>
      ) : null}
      {previous.length && contract.status !== "terminated" ? (
        <Alert>
          {previous.map(({ contract: c, termination: t }) => (
            <p key={c.id} className="text-sm">
              Reangajat. Contractul anterior nr. {c.number} (marca {c.employeeNo}, {c.jobTitle}) a încetat
              {t ? ` la ${formatRo(t.terminationDate)}, temei: ${basisLabel(t)}` : ""}.{" "}
              <Link href={`/app/employees/${personId}?tab=contract&c=${c.id}`} className="underline">
                Vezi contractul încetat
              </Link>
            </p>
          ))}
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Documente din modele</CardTitle>
          <CardDescription>Platforma verifică datele obligatorii înainte de generare și arată ce lipsește.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <div className="flex flex-wrap gap-2">
            <Link href={gen("contract")} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Generează contractul individual de muncă
            </Link>
          </div>
          {addenda.length ? (
            <ul className="grid gap-1">
              {addenda.map((a) => (
                <li key={a.addendumNo} className="flex flex-wrap items-center gap-2">
                  <Link href={gen("addendum", `&aa=${a.addendumNo}`)} className="font-medium underline">
                    Generează AA{a.addendumNo}
                  </Link>
                  <span className="text-muted-foreground">
                    din {formatRo(a.effectiveDate)}: {a.fields.join(", ").toLowerCase()}
                    {a.scheduled ? " (programat)" : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Nu există acte adiționale pentru acest contract.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Suspendări</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          {suspensions.length ? (
            <ul className="grid gap-4">
              {suspensions.map((s) => (
                <li key={s.id} className="grid gap-2 rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {formatRo(s.startDate)} – {s.resumedOn ? formatRo(addDays(s.resumedOn, -1)) : s.plannedEndDate ? formatRo(s.plannedEndDate) : "nedeterminat"}
                    </span>
                    {s.current ? <Badge variant="warning">În curs</Badge> : s.startDate > today ? <Badge variant="outline">Programată</Badge> : null}
                    <span className="text-muted-foreground">{s.title}</span>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Link href={gen("suspension", `&s=${s.id}`)} className="underline">
                      Generează decizia de suspendare
                    </Link>
                    {s.resumedOn ? (
                      <Link href={gen("resumption", `&s=${s.id}`)} className="underline">
                        Generează decizia de încetare a suspendării (reluare {formatRo(s.resumedOn)})
                      </Link>
                    ) : null}
                  </div>
                  {!s.resumedOn && contract.status !== "terminated" ? (
                    <ResumeForm personId={personId} contractId={contract.id} suspensionId={s.id} defaultDate={s.plannedEndDate ? addDays(s.plannedEndDate, 1) : ""} />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Contractul nu a fost suspendat.</p>
          )}
        </CardContent>
      </Card>

      {contract.status !== "terminated" && !termination ? (
        <div className="flex flex-wrap gap-2">
          <Link href={`${base}/suspend`} className={buttonVariants({ variant: "outline" })}>
            Suspendă contractul
          </Link>
          <Link href={`${base}/terminate`} className={buttonVariants({ variant: "destructive" })}>
            Încetare contract
          </Link>
        </div>
      ) : null}
    </>
  );
}
