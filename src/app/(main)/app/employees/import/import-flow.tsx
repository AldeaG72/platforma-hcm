"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { SubmitButton } from "@/components/forms/form-parts";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { applyImportAction, checkImportAction, discardImportAction, type ImportState } from "../actions";

export function ImportFlow() {
  const [state, check] = useActionState(checkImportAction, {} as ImportState);
  const [result, setResult] = useState<ImportState | null>(null);
  const [pending, start] = useTransition();
  const c = state.check;

  if (result?.done) {
    return (
      <div className="grid gap-4">
        <Alert variant="success">{result.done}</Alert>
        <div>
          <Link href="/app/employees" className={buttonVariants()}>
            Vezi lista de angajați
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>1. Descărcați modelul și completați-l</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <p>
            Modelul are câte o foaie pentru angajați, contracte și persoane în întreținere, legate prin CNP (sau marcă pentru străinii fără CNP). Listele derulante
            folosesc departamentele, echipele, punctele de lucru și programele din setările firmei.
          </p>
          <div>
            <Link href="/app/employees/import/template" prefetch={false} className={buttonVariants({ variant: "outline" })}>
              Descarcă modelul Excel
            </Link>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>2. Încărcați fișierul pentru verificare</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={check} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="grid gap-1.5">
              <Label htmlFor="file">Fișier Excel (.xlsx)</Label>
              <Input id="file" name="file" type="file" accept=".xlsx" required />
            </div>
            <SubmitButton pendingText="Se verifică…">Verifică fișierul</SubmitButton>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">Nimic nu se salvează la acest pas.</p>
        </CardContent>
      </Card>

      {state.error || result?.error ? <Alert variant="destructive">{result?.error ?? state.error}</Alert> : null}

      {c ? (
        <Card>
          <CardHeader>
            <CardTitle>3. Rezultatul verificării</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              <li>Persoane noi: <strong>{c.summary.personsNew}</strong></li>
              <li>Persoane actualizate: <strong>{c.summary.personsUpdated}</strong></li>
              <li>Contracte noi: <strong>{c.summary.contractsNew}</strong></li>
              <li>Contracte actualizate: <strong>{c.summary.contractsUpdated}</strong></li>
              <li>Persoane în întreținere: <strong>{c.summary.dependents}</strong></li>
              <li>Modificări de contract: <strong>{c.summary.changes}</strong></li>
              <li>Suspendări: <strong>{c.summary.suspensions}</strong></li>
              <li>Încetări: <strong>{c.summary.terminations}</strong></li>
            </ul>
            {c.errors.length ? (
              <>
                <Alert variant="destructive">
                  Fișierul are {c.errors.length} {c.errors.length === 1 ? "eroare" : "erori"}. Corectați-le în Excel și încărcați-l din nou; nu s-a salvat nimic.
                </Alert>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Foaie</TableHead>
                      <TableHead>Rând</TableHead>
                      <TableHead>Problemă</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {c.errors.map((e, i) => (
                      <TableRow key={i}>
                        <TableCell>{e.sheet}</TableCell>
                        <TableCell>{e.row || "—"}</TableCell>
                        <TableCell>{e.message}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </>
            ) : (
              <>
                {[...c.plan.persons.filter((p) => p.overwrites.length).map((p) => ({ who: p.name, list: p.overwrites })), ...c.plan.contracts.filter((k) => k.overwrites.length).map((k) => ({ who: `Contract marca ${k.employeeNo}`, list: k.overwrites }))].length ? (
                  <div className="grid gap-2">
                    <p className="text-sm font-medium">Se vor suprascrie:</p>
                    <ul className="grid gap-2 text-sm">
                      {c.plan.persons
                        .filter((p) => p.overwrites.length)
                        .map((p) => (
                          <li key={p.key} className="rounded-md border p-2">
                            <strong>{p.name}</strong>: {p.overwrites.join("; ")}
                          </li>
                        ))}
                      {c.plan.contracts
                        .filter((k) => k.overwrites.length)
                        .map((k) => (
                          <li key={k.employeeNo} className="rounded-md border p-2">
                            <strong>Contract marca {k.employeeNo}</strong>: {k.overwrites.join("; ")}
                          </li>
                        ))}
                    </ul>
                  </div>
                ) : null}
                <Alert variant="success">Fișierul nu are erori. Confirmați pentru a salva totul (sau nimic, dacă apare o problemă).</Alert>
                <div className="flex gap-2">
                  <Button
                    disabled={pending || !c.batchId}
                    onClick={() => start(async () => setResult(await applyImportAction(c.batchId!)))}
                  >
                    {pending ? "Se salvează…" : "Confirmă și salvează"}
                  </Button>
                  <Button variant="outline" disabled={pending} onClick={() => start(async () => { await discardImportAction(c.batchId!); window.location.reload(); })}>
                    Renunță
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
