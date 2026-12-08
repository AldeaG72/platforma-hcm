import Link from "next/link";
import { Download, FileSpreadsheet, Package } from "lucide-react";
import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/payroll/forms";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BANK_EXPORTERS, PAYROLL_STATUS_LABELS, STATEMENT_ISSUE_LABELS, type PayrollStatus } from "@/lib/payroll";
import { monthNameRo } from "@/lib/timesheet";
import { cn } from "@/lib/utils";
import type { payrollMonthView, bankPayments } from "@/server/payroll";
import {
  assignFileAction,
  decideStatementAction,
  deleteFileAction,
  payrollMessageAction,
  publishFilesAction,
  uploadFilesAction,
  uploadStatementAction,
  type Scope,
} from "@/app/(main)/payroll-actions";
import { DownloadButton } from "@/components/download-button";

type View = Awaited<ReturnType<typeof payrollMonthView>>;
type Payments = Awaited<ReturnType<typeof bankPayments>>;

const lei = (n: number | null | undefined) => (n ?? 0).toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

const STEPS: PayrollStatus[] = ["timesheet_validated", "downloaded", "statement_uploaded", "approved"];

export function PayrollStatusBadge({ status }: { status: PayrollStatus | null }) {
  if (!status) return <Badge variant="outline">Pontaj nevalidat</Badge>;
  const variant = status === "approved" ? "success" : status === "returned" ? "destructive" : "warning";
  return <Badge variant={variant}>{PAYROLL_STATUS_LABELS[status]}</Badge>;
}

function Steps({ status }: { status: PayrollStatus }) {
  const at = status === "returned" ? 2 : STEPS.indexOf(status);
  return (
    <ol className="flex flex-wrap gap-2 text-xs" aria-label="Stadiul lunii">
      {STEPS.map((s, i) => (
        <li key={s} className={cn("rounded-full border px-3 py-1", i < at && "border-success/40 bg-success/10", i === at && (status === "returned" ? "border-destructive bg-destructive/10 font-medium" : "border-primary bg-primary/10 font-medium"), i > at && "text-muted-foreground")}>
          {i + 1}. {i === 2 && status === "returned" ? "Stat returnat furnizorului" : PAYROLL_STATUS_LABELS[s]}
        </li>
      ))}
    </ol>
  );
}

/**
 * The payroll month (SPEC §6.14), shared by HR and the payroll provider: status,
 * monthly package, statement with its checks, payslips, bank file (HR) and messages.
 */
export function PayrollPanel({ view, scope, base, payments, hasProvider = true }: { view: View; scope: Scope; base: string; payments?: Payments; hasProvider?: boolean }) {
  const isHr = scope.kind === "hr";
  const pm = view.payroll;
  // Step 2 can be skipped: we only warn (de confirmat: block instead?).
  const packageNotDownloaded = hasProvider && pm && !pm.downloadedAt;
  const month = view.month;
  if (!pm) {
    return (
      <Alert>
        Pontajul pentru {monthNameRo(month)} nu este încă validat de HR{view.timesheetStatus === "open" ? " (este deschis)" : ""}. Luna de salarizare începe după validare.{" "}
        {isHr ? (
          <Link href={`/app/timesheet?month=${month}`} className="font-medium underline">
            Deschide pontajul
          </Link>
        ) : null}
      </Alert>
    );
  }
  const pending = pm.files.filter((f) => f.status === "pending");
  const published = pm.files.filter((f) => f.status === "published");
  const diffs = pm.current?.differences ?? [];
  return (
    <div className="grid min-w-0 gap-4">
      <Steps status={pm.status} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Package className="size-4" /> Pachetul lunii
            </CardTitle>
            <CardDescription>
              Pontaj clasic și condică, tichete de masă, variabilele lunii{pm.decision ? ` și decizia de primă nr. ${pm.decision.number}` : ""}, modificările lunii cu documentele semnate, concediile medicale cu certificatele.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <a href={`${base}/package?month=${month}`} className={buttonVariants({})}>
              <Download className="size-4" /> Descarcă pachetul (ZIP)
            </a>
            <span className="text-xs text-muted-foreground">{pm.downloadedAt ? `Descărcat de furnizor la ${when.format(pm.downloadedAt)}` : "Nedescărcat încă de furnizor"}</span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSpreadsheet className="size-4" /> Statul de plată
            </CardTitle>
            <CardDescription>Pe modelul platformei (cu rândurile angajaților din lună și un rând exemplu).</CardDescription>
            <div className="pt-1">
              <DownloadButton href={`${base}/template?month=${month}`}>Descarcă modelul statului</DownloadButton>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3">
            {pm.canUpload && packageNotDownloaded ? (
              <p className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning-text">
                Pachetul lunii nu a fost descărcat încă de furnizor. Statul trebuie făcut pe pontajul, variabilele și modificările validate din pachet.
              </p>
            ) : null}
            {pm.canUpload ? (
              <ActionForm action={uploadStatementAction.bind(null, scope, month)} submit={pm.current ? "Încarcă un stat corectat" : "Încarcă statul"} pendingText="Se verifică…" variant={pm.current ? "outline" : "default"}>
                <Label htmlFor="stat-file">Fișierul statului (.xlsx)</Label>
                <Input id="stat-file" name="file" type="file" accept=".xlsx" required />
              </ActionForm>
            ) : (
              <p className="text-sm text-muted-foreground">Statul a fost aprobat de HR{pm.approvedByName ? ` (${pm.approvedByName}, ${pm.approvedAt ? when.format(pm.approvedAt) : ""})` : ""} și este final.</p>
            )}
            {pm.current ? (
              <p className="text-xs text-muted-foreground">
                Stat curent: {pm.current.fileName}, încărcat de {pm.current.uploadedByName} ({pm.current.uploadedByRole === "provider" ? "furnizor" : "HR"}) la {when.format(pm.current.createdAt)}.
                {pm.history.length ? ` Versiuni anterioare: ${pm.history.length}.` : ""}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {pm.current ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Stat {monthNameRo(month)}</CardTitle>
            <CardDescription>
              {pm.lines.length} contracte · brut {lei(pm.totals.gross)} lei · net {lei(pm.totals.net)} lei · rest de plată {lei(pm.totals.payable)} lei · cost total {lei(pm.totals.totalCost)} lei
            </CardDescription>
            <div className="pt-1">
              <DownloadButton href={`${base}/statement?month=${month}`}>Descarcă statul (Excel)</DownloadButton>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3">
            {diffs.length ? (
              <Alert variant="destructive">
                <p className="font-medium">
                  {diffs.length} {diffs.length === 1 ? "diferență" : "diferențe"} de verificat înainte de aprobare:
                </p>
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {diffs.map((d, i) => (
                    <li key={i}>
                      <span className="font-medium">{STATEMENT_ISSUE_LABELS[d.kind] ?? d.kind}</span> – {d.name ? `${d.name}${d.employeeNo ? ` (marca ${d.employeeNo})` : ""}: ` : ""}
                      {d.message}
                    </li>
                  ))}
                </ul>
              </Alert>
            ) : (
              <Alert variant="success">Verificările au trecut: toți angajații din lună sunt în stat, sumele se leagă, salariile de bază corespund profilului.</Alert>
            )}
            <details>
              <summary className="cursor-pointer text-sm font-medium text-primary">Rândurile statului</summary>
              <div className="mt-2 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Marca</TableHead>
                      <TableHead>Nume</TableHead>
                      <TableHead className="text-right">Salariu de bază</TableHead>
                      <TableHead className="text-right">Brut</TableHead>
                      <TableHead className="text-right">CAS</TableHead>
                      <TableHead className="text-right">CASS</TableHead>
                      <TableHead className="text-right">Impozit</TableHead>
                      <TableHead className="text-right">Net</TableHead>
                      <TableHead className="text-right">Rest de plată</TableHead>
                      <TableHead className="text-right">Cost total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pm.lines.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell>{l.employeeNo}</TableCell>
                        <TableCell className="whitespace-nowrap">{l.name}</TableCell>
                        {[l.baseSalary, l.gross, l.cas, l.cass, l.incomeTax, l.net, l.payable, l.totalCost].map((v, i) => (
                          <TableCell key={i} className="text-right tabular-nums">
                            {lei(v)}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </details>
            {isHr && pm.canDecide && packageNotDownloaded ? (
              <Alert className="border-warning/40 bg-warning/10 text-warning-text">
                Atenție: furnizorul nu a descărcat pachetul lunii. Verificați că statul a fost calculat pe datele validate înainte de aprobare.
              </Alert>
            ) : null}
            {isHr && pm.canDecide ? (
              <div className="grid gap-4 border-t pt-3 md:grid-cols-2">
                <ActionForm action={decideStatementAction.bind(null, month, "approve")} submit="Aprobă statul" pendingText="Se aprobă…">
                  <Label htmlFor="approve-msg">Mesaj pentru furnizor (opțional)</Label>
                  <Textarea id="approve-msg" name="message" rows={2} />
                </ActionForm>
                <ActionForm action={decideStatementAction.bind(null, month, "return")} submit="Returnează furnizorului" variant="outline" pendingText="Se trimite…">
                  <Label htmlFor="return-msg">Ce trebuie corectat *</Label>
                  <Textarea id="return-msg" name="message" rows={2} />
                </ActionForm>
              </div>
            ) : null}
            {!isHr && pm.status === "statement_uploaded" ? <p className="text-sm text-muted-foreground">Statul așteaptă aprobarea HR.</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Fluturași și documente pe angajat</CardTitle>
          <CardDescription>
            Mai multe PDF-uri sau o arhivă ZIP. Fiecare fișier se atribuie după <strong>marca de la începutul numelui</strong> (ex. <code>0531.pdf</code> sau <code>0531_Popescu.pdf</code>) sau după CNP. Cele nepotrivite rămân nepublicate.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <ActionForm action={uploadFilesAction.bind(null, scope, month)} submit="Încarcă și potrivește" pendingText="Se încarcă…" variant="outline">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <Label htmlFor="files-kind">Ce încărcați</Label>
                <NativeSelect id="files-kind" name="kind" defaultValue="payslip">
                  <option value="payslip">Fluturași de salariu</option>
                  <option value="document">Alt document pe angajat (adeverințe etc.)</option>
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="files-title">Denumirea documentului (pentru „alt document”)</Label>
                <Input id="files-title" name="title" placeholder="ex. Adeverință de stagiu de cotizare" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="files-input">Fișierele</Label>
                <Input id="files-input" name="files" type="file" accept=".pdf,.zip" multiple required />
              </div>
            </div>
          </ActionForm>

          {pending.length ? (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">De publicat ({pending.length})</h3>
                {pending.some((f) => f.contractId) ? (
                  <ActionButton action={publishFilesAction.bind(null, scope, month)} variant="secondary" confirm="Publicați fișierele potrivite? Angajații le vor vedea în contul lor.">
                    Publică fișierele potrivite ({pending.filter((f) => f.contractId).length})
                  </ActionButton>
                ) : null}
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fișier</TableHead>
                    <TableHead>Document</TableHead>
                    <TableHead>Potrivire</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pending.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell>
                        <DownloadButton href={`${base}/files/${f.id}`} className="max-w-full">
                          <span className="truncate">{f.fileName}</span>
                        </DownloadButton>
                      </TableCell>
                      <TableCell className="text-sm">{f.title}</TableCell>
                      <TableCell>
                        {f.contractId ? (
                          <span className="text-sm">
                            Marca {f.employeeNo} · {f.personName}
                          </span>
                        ) : (
                          <ActionForm action={assignFileAction.bind(null, scope, f.id)} submit="Atribuie" inline variant="outline">
                            <NativeSelect name="contractId" aria-label={`Marca pentru ${f.fileName}`} className="w-36" required defaultValue="">
                              <option value="">nepotrivit – alegeți marca</option>
                              {pm.contractOptions.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.employeeNo}
                                </option>
                              ))}
                            </NativeSelect>
                          </ActionForm>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <ActionButton action={deleteFileAction.bind(null, scope, f.id)} variant="ghost" confirm="Ștergeți fișierul nepublicat?">
                          Șterge
                        </ActionButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
          <p className="text-sm text-muted-foreground">
            Publicate în luna aceasta: {published.filter((f) => f.kind === "payslip").length} fluturași, {published.filter((f) => f.kind === "document").length} alte documente.
          </p>
        </CardContent>
      </Card>

      {isHr ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Fișierul de plată pentru bancă</CardTitle>
            <CardDescription>Nume și IBAN din profil, suma = restul de plată din statul aprobat. Plata o faceți din aplicația băncii.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {!payments ? (
              <p className="text-sm text-muted-foreground">Disponibil după aprobarea statului.</p>
            ) : (
              <>
                <p className="text-sm">
                  {payments.ok.length} plăți · total <strong>{lei(payments.total)} lei</strong>
                </p>
                {payments.problems.length ? (
                  <Alert variant="destructive">
                    <p className="font-medium">Nu intră în fișier (corectați în profil și generați din nou):</p>
                    <ul className="mt-1 list-disc pl-5 text-sm">
                      {payments.problems.map((p) => (
                        <li key={p.employeeNo}>
                          {p.name} (marca {p.employeeNo}): {p.message}
                        </li>
                      ))}
                    </ul>
                  </Alert>
                ) : null}
                <form action="/app/payroll/bank" method="get" className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="month" value={month} />
                  <div className="grid gap-1.5">
                    <Label htmlFor="bank-format">Formatul băncii</Label>
                    <NativeSelect id="bank-format" name="format" defaultValue={BANK_EXPORTERS[0].key}>
                      {BANK_EXPORTERS.map((e) => (
                        <option key={e.key} value={e.key}>
                          {e.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <button type="submit" className={buttonVariants({ variant: "outline" })} disabled={!payments.ok.length}>
                    <Download className="size-4" /> Descarcă fișierul de plată
                  </button>
                </form>
                <p className="text-xs text-muted-foreground">Formatele băncilor sunt de confirmat (SPEC §14.4); deocamdată există formatul generic CSV.</p>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Mesaje pe lună</CardTitle>
          <CardDescription>Între HR și furnizorul payroll, în locul emailurilor.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {pm.messages.length ? (
            <ul className="grid gap-2">
              {pm.messages.map((m) => (
                <li key={m.id} className={cn("rounded-md border p-2 text-sm", m.authorRole === "hr" ? "bg-muted/40" : "bg-primary/5")}>
                  <p className="text-xs text-muted-foreground">
                    {m.authorName} · {m.authorRole === "hr" ? "HR" : "Furnizor payroll"} · {when.format(m.createdAt)}
                  </p>
                  <p className="whitespace-pre-line">{m.body}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Niciun mesaj.</p>
          )}
          <ActionForm action={payrollMessageAction.bind(null, scope, month)} submit="Trimite mesajul" variant="outline">
            <Label htmlFor="msg-body">Mesaj</Label>
            <Textarea id="msg-body" name="body" rows={2} />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
