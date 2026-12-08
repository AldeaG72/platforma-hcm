import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/payroll/forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROUTE_LABELS } from "@/lib/payroll";
import { TEMPLATES } from "@/lib/template-catalog";
import { requireCompanyRole } from "@/lib/viewer";
import { listRequestTypes } from "@/server/document-requests";
import { createRequestTypeAction, updateRequestTypeAction } from "@/app/(main)/payroll-actions";

export const metadata = { title: "Setări – solicitări" };

const CERTIFICATES = ["certificate_employee", "certificate_seniority", "certificate_contributions"] as const;

/** Which documents employees may request and the route of each (SPEC §6.13). */
export default async function RequestSettingsPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const types = await listRequestTypes(viewer.companyId);
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Documente pe care le pot cere angajații</CardTitle>
          <CardDescription>
            „Doar HR”: HR generează documentul din model (dacă are unul), îl semnează și îl încarcă. „Cu outsourcing”: furnizorul payroll pregătește documentul, HR îl verifică, îl înregistrează și îl semnează.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead>Traseu</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Stare</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {types.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">
                    {t.name}
                    {t.askPeriod ? <span className="ml-1 text-xs text-muted-foreground">(cere perioada)</span> : null}
                  </TableCell>
                  <TableCell className="text-sm">{ROUTE_LABELS[t.route as "hr_only" | "outsourcing"]}</TableCell>
                  <TableCell className="text-sm">{t.templateCode && t.route === "hr_only" ? (TEMPLATES[t.templateCode as keyof typeof TEMPLATES]?.title ?? t.templateCode) : "–"}</TableCell>
                  <TableCell>{t.isActive ? <Badge variant="success">Activ</Badge> : <Badge variant="secondary">Inactiv</Badge>}</TableCell>
                  <TableCell className="flex justify-end gap-1">
                    <ActionButton action={updateRequestTypeAction.bind(null, t.id, { route: t.route === "hr_only" ? "outsourcing" : "hr_only" })} variant="ghost">
                      {t.route === "hr_only" ? "Trimite la outsourcing" : "Doar HR"}
                    </ActionButton>
                    <ActionButton action={updateRequestTypeAction.bind(null, t.id, { isActive: t.isActive ? "off" : "on" })} variant="ghost">
                      {t.isActive ? "Dezactivează" : "Activează"}
                    </ActionButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Adaugă un tip de document</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={createRequestTypeAction} submit="Adaugă">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <Label htmlFor="rt-name">Denumire *</Label>
                <Input id="rt-name" name="name" placeholder="ex. Adeverință pentru bancă" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rt-route">Traseu *</Label>
                <NativeSelect id="rt-route" name="route" defaultValue="outsourcing">
                  <option value="outsourcing">{ROUTE_LABELS.outsourcing}</option>
                  <option value="hr_only">{ROUTE_LABELS.hr_only}</option>
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rt-template">Model (doar HR)</Label>
                <NativeSelect id="rt-template" name="templateCode" defaultValue="">
                  <option value="">fără model</option>
                  {CERTIFICATES.map((c) => (
                    <option key={c} value={c}>
                      {TEMPLATES[c].title}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="askPeriod" /> Angajatul indică perioada (ex. venit, stagiu de cotizare)
            </label>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
