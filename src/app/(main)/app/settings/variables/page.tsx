import { ActionButton } from "@/components/action-button";
import { ActiveBadge } from "@/components/status-badges";
import { VariableTypeForm } from "@/components/timesheet/timesheet-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { listVariableTypes, VARIABLE_KIND_LABELS } from "@/server/variables";
import { createVariableTypeAction, setVariableTypeActiveAction } from "../../timesheet/actions";

export const metadata = { title: "Tipuri de variabile" };

export default async function VariableTypesPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const types = await listVariableTypes(await leaveActorOf(viewer));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tipuri de variabile salariale</CardTitle>
        <CardDescription>Ce se poate introduce în „Variabilele lunii” și în fișierul de import. Tipurile marcate „decizie de primă” apar în decizia generată din model. De confirmat: lista propusă.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Denumire</TableHead>
              <TableHead>Tip</TableHead>
              <TableHead className="hidden sm:table-cell">Decizie de primă</TableHead>
              <TableHead className="hidden sm:table-cell">Stare</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {types.map((t) => (
              <TableRow key={t.id}>
                <TableCell>{t.name}</TableCell>
                <TableCell>{VARIABLE_KIND_LABELS[t.kind]}</TableCell>
                <TableCell className="hidden sm:table-cell">{t.inBonusDecision ? "da" : "—"}</TableCell>
                <TableCell className="hidden sm:table-cell">
                  <ActiveBadge active={t.isActive} />
                </TableCell>
                <TableCell className="text-right">
                  <ActionButton action={setVariableTypeActiveAction.bind(null, t.id, !t.isActive)}>{t.isActive ? "Dezactivează" : "Activează"}</ActionButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <VariableTypeForm action={createVariableTypeAction} />
      </CardContent>
    </Card>
  );
}
