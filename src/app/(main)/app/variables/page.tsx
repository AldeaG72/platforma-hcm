import { Download } from "lucide-react";
import { ActionButton } from "@/components/action-button";
import { ImportVariablesForm, VariableForm } from "@/components/timesheet/timesheet-actions";
import { MonthNav } from "@/components/timesheet/timesheet-ui";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isValidMonth, monthNameRo } from "@/lib/timesheet";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { todayIso } from "@/server/personnel";
import { bonusDecisionPreview, variablesPage } from "@/server/variables";
import { addVariableAction, deleteVariableAction, importVariablesAction } from "../timesheet/actions";
import { DownloadButton } from "@/components/download-button";

export const metadata = { title: "Variabilele lunii" };

const lei = (n: number) => n.toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Monthly variables (SPEC §6.12): bonuses, advances, deductions per employee; import; bonus decision. */
export default async function VariablesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const actor = await leaveActorOf(viewer);
  const sp = await searchParams;
  const today = todayIso();
  const month = sp.month && isValidMonth(sp.month) ? sp.month : today.slice(0, 7);
  const [{ types, lines, contracts, totals }, decision] = await Promise.all([variablesPage(actor, month), bonusDecisionPreview(actor, month)]);
  const active = types.filter((t) => t.isActive);
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title="Variabilele lunii"
        description="Primele, bonusurile, avansurile și reținerile de transmis furnizorului de salarizare. Tipurile se configurează în Setări firmă → Variabile."
        actions={
          <a href={`/app/variables/export?month=${month}`} className={buttonVariants({ variant: "outline" })}>
            <Download className="size-4" /> Export Excel
          </a>
        }
      />
      <MonthNav month={month} baseHref="/app/variables" />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Adaugă o variabilă</CardTitle>
        </CardHeader>
        <CardContent>
          <VariableForm action={addVariableAction.bind(null, month)} contracts={contracts} types={active.map((t) => ({ id: t.id, name: t.name }))} />
        </CardContent>
      </Card>

      <section className="grid gap-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="font-medium capitalize">{monthNameRo(month)}</h2>
          <span className="text-sm text-muted-foreground">
            {lines.length} {lines.length === 1 ? "rând" : "rânduri"}
            {Object.entries(totals).length ? ` · ${Object.entries(totals).map(([k, v]) => `${k}: ${lei(v)} lei`).join(" · ")}` : ""}
          </span>
        </div>
        {lines.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Angajat</TableHead>
                <TableHead>Marca</TableHead>
                <TableHead>Tip</TableHead>
                <TableHead className="text-right">Sumă (lei)</TableHead>
                <TableHead className="hidden md:table-cell">Observații</TableHead>
                <TableHead className="hidden md:table-cell">Adăugat de</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((l) => (
                <TableRow key={l.line.id}>
                  <TableCell>
                    {l.lastName} {l.firstName}
                  </TableCell>
                  <TableCell>{l.employeeNo}</TableCell>
                  <TableCell>
                    {l.typeName} {l.kind === "deduction" ? <Badge variant="secondary">reținere</Badge> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{lei(Number(l.line.amount))}</TableCell>
                  <TableCell className="hidden md:table-cell">{l.line.note}</TableCell>
                  <TableCell className="hidden text-xs md:table-cell">
                    {l.line.createdByName}
                    {l.line.source === "import" ? " (import)" : ""}
                  </TableCell>
                  <TableCell className="text-right">
                    <ActionButton action={deleteVariableAction.bind(null, l.line.id)} confirm="Ștergeți această variabilă?" variant="ghost">
                      Șterge
                    </ActionButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">Nu există variabile pentru această lună.</p>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Import din Excel</CardTitle>
            <CardDescription>
              Coloane: CNP, marcă, nume, tip variabilă, sumă (lei), observații.
            </CardDescription>
            <div className="pt-1">
              <DownloadButton href="/app/variables/template">Descarcă modelul de import</DownloadButton>
            </div>
          </CardHeader>
          <CardContent>
            <ImportVariablesForm action={importVariablesAction.bind(null, month)} />
          </CardContent>
        </Card>
        <Card id="decizie">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Decizia de primă</CardTitle>
            <CardDescription>
              Din variabilele de tip „{types.filter((t) => t.inBonusDecision).map((t) => t.name).join("”, „") || "—"}”: {decision.list.length} angajați, total {lei(decision.total)} lei.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {sp.decisionError ? <Alert variant="destructive">{sp.decisionError}</Alert> : null}
            {decision.list.length ? (
              <form action="/app/variables/decision" method="get" className="grid gap-3">
                <input type="hidden" name="month" value={month} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <Label htmlFor="f-nr">
                      Numărul deciziei <span className="text-destructive">*</span>
                    </Label>
                    <Input id="f-nr" name="nr" required maxLength={40} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="f-data">
                      Data deciziei <span className="text-destructive">*</span>
                    </Label>
                    <Input id="f-data" name="data" type="date" required defaultValue={today} />
                  </div>
                </div>
                <div>
                  <button type="submit" className={buttonVariants()}>
                    Generează decizia (Word)
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-sm text-muted-foreground">Nu există prime în această lună.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
