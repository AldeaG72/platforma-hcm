"use client";

import { useActionState } from "react";
import { visibilityAction } from "@/app/(main)/app/leave/actions";
import { FormMessage, SelectField, SubmitButton, type Option } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";
import { SENSITIVE_FIELDS } from "@/lib/leave";

export function VisibilityForm({ title, managerPersonId, fields, removable, managers }: { title: string; managerPersonId: string | null; fields: Record<string, boolean>; removable?: boolean; managers?: Option[] }) {
  const [state, action] = useActionState(visibilityAction, initialFormState);
  return (
    <form action={action} className="grid gap-3 rounded-lg border p-4" key={state.ok ? state.nonce : "f"}>
      <h2 className="text-sm font-semibold">{title}</h2>
      <FormMessage state={state} />
      {managers ? (
        <SelectField name="managerPersonId" label="Managerul" options={managers} state={state} required className="max-w-sm" />
      ) : (
        <input type="hidden" name="managerPersonId" value={managerPersonId ?? ""} />
      )}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {SENSITIVE_FIELDS.map((f) => (
          <label key={f.key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name={`f_${f.key}`} defaultChecked={Boolean(fields[f.key])} className="size-4" /> {f.label}
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <SubmitButton variant="outline">{managers ? "Adaugă excepția" : "Salvează"}</SubmitButton>
        {removable ? (
          <button type="submit" name="remove" value="1" className="text-sm text-destructive hover:underline">
            Șterge excepția
          </button>
        ) : null}
      </div>
    </form>
  );
}
