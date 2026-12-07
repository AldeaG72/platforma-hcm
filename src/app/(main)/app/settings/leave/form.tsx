"use client";

import { useActionState } from "react";
import { leaveSettingsAction } from "@/app/(main)/app/leave/actions";
import { Field, FieldErrors, FormMessage, FormSection, SelectField, SubmitButton } from "@/components/forms/form-parts";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { initialFormState } from "@/lib/form";

type T = { id: string; key: string; code: string; name: string; kind: "annual" | "none" | "event"; eventDays: number | null; unit: "working" | "calendar"; isActive: boolean; documentLabel: string | null; paid: boolean };

export function LeaveSettingsForm({ setting, types }: { setting: { rounding: string; carryoverMonths: number; sickOriginalDay: number }; types: T[] }) {
  const [state, action] = useActionState(leaveSettingsAction, initialFormState);
  return (
    <form action={action} className="grid gap-6" key={state.ok ? state.nonce : "f"}>
      <FormMessage state={state} />
      <FormSection title="Reguli" description="Concediul de odihnă se acumulează lunar, proporțional cu zilele de contract din lună.">
        <SelectField
          name="rounding"
          label="Rotunjirea zilelor acumulate"
          defaultValue={setting.rounding}
          placeholder={null}
          options={[
            { value: "nearest", label: "La cel mai apropiat întreg" },
            { value: "down", label: "În jos" },
            { value: "up", label: "În sus" },
          ]}
          state={state}
        />
        <Field name="carryoverMonths" label="Zilele reportate expiră după (luni)" inputMode="numeric" defaultValue={String(setting.carryoverMonths)} state={state} hint="Codul muncii art. 146: 18 luni de la anul următor." />
        <Field name="sickOriginalDay" label="Originalul CM se predă până în ziua" inputMode="numeric" defaultValue={String(setting.sickOriginalDay)} state={state} hint="A lunii următoare sfârșitului concediului." />
      </FormSection>
      <div className="grid gap-2">
        <h2 className="text-sm font-semibold">Tipuri de concediu</h2>
        <p className="text-xs text-muted-foreground">Zilele pentru evenimente sunt cele din Codul muncii și HG 250/1992; le puteți mări dacă așa prevede contractul colectiv sau regulamentul intern.</p>
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tip</TableHead>
                <TableHead>Cod</TableHead>
                <TableHead>Zile</TableHead>
                <TableHead className="hidden md:table-cell">Document</TableHead>
                <TableHead>Activ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {types.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>
                    <div className="font-medium">{t.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {t.unit === "calendar" ? "zile calendaristice" : "zile lucrătoare"}
                      {t.paid ? "" : " · neplătit"}
                    </div>
                  </TableCell>
                  <TableCell>{t.code}</TableCell>
                  <TableCell>
                    {t.kind === "event" ? (
                      <>
                        <Input name={`days_${t.id}`} defaultValue={state.values?.[`days_${t.id}`] ?? String(t.eventDays ?? "")} inputMode="numeric" className="w-20" aria-label={`Zile – ${t.name}`} />
                        <FieldErrors errors={state.fieldErrors?.[`days_${t.id}`]} />
                      </>
                    ) : t.kind === "annual" ? (
                      <span className="text-xs text-muted-foreground">din contract</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">după caz</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-xs md:table-cell">{t.documentLabel ?? "—"}</TableCell>
                  <TableCell>
                    <input type="checkbox" name={`active_${t.id}`} defaultChecked={t.isActive} disabled={t.key === "co"} className="size-4" aria-label={`Activ – ${t.name}`} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
      <div>
        <SubmitButton>Salvează</SubmitButton>
      </div>
    </form>
  );
}
