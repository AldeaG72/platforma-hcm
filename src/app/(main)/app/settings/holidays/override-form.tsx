"use client";

import { useActionState, useState } from "react";
import { Field, FieldErrors, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatRo } from "@/lib/dates";
import { initialFormState } from "@/lib/form";
import type { Holiday } from "@/lib/holidays";
import { addHolidayOverrideAction } from "../actions";

export function OverrideForm({ year, legal }: { year: number; legal: Holiday[] }) {
  const [state, action] = useActionState(addHolidayOverrideAction, initialFormState);
  const [kind, setKind] = useState<"added" | "removed">("added");
  return (
    <form action={action} className="grid gap-3 rounded-md border bg-muted/40 p-4">
      <FormMessage state={state} />
      <div className="grid gap-1.5 sm:max-w-xs">
        <Label htmlFor="kind">Tip corecție</Label>
        <NativeSelect id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as "added" | "removed")}>
          <option value="added">Adaugă o zi liberă</option>
          <option value="removed">Scoate o sărbătoare legală</option>
        </NativeSelect>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {kind === "added" ? (
          <>
            <Field name="date" label="Data" type="date" min={`${year}-01-01`} max={`${year}-12-31`} required state={state} />
            <Field name="name" label="Denumire" required state={state} placeholder="Ex.: Zi liberă – decizie internă" />
            <Field name="reason" label="Motiv (opțional)" state={state} />
          </>
        ) : (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="date-removed">Sărbătoarea</Label>
              <NativeSelect id="date-removed" name="date" required>
                {legal.map((h) => (
                  <option key={h.date} value={h.date}>
                    {formatRo(h.date)} – {h.name}
                  </option>
                ))}
              </NativeSelect>
              <FieldErrors errors={state.fieldErrors?.date} />
            </div>
            <Field name="reason" label="Motiv" required state={state} className="sm:col-span-2" />
          </>
        )}
      </div>
      <div>
        <SubmitButton>Salvează corecția</SubmitButton>
      </div>
    </form>
  );
}
