"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";
import { addEntryAction, setStartNumberAction } from "./actions";

export function EntryForm({ kind, suggested, today }: { kind: string; suggested: number; today: string }) {
  const [state, action] = useActionState(addEntryAction.bind(null, kind), initialFormState);
  const s = state.ok ? initialFormState : state;
  return (
    <form action={action} className="grid gap-3 rounded-md border bg-muted/40 p-4" key={state.ok ? state.nonce : "f"}>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[120px_160px_1fr_1fr]">
        <Field name="number" label="Număr" inputMode="numeric" defaultValue={String(suggested)} state={s} required hint={`Propus: ${suggested}`} />
        <Field name="entryDate" label="Data" type="date" defaultValue={today} state={s} required />
        <Field name="subject" label="Obiect / document" state={s} required />
        <Field name="counterpart" label="Pentru cine / de la cine" state={s} />
      </div>
      {s.fieldErrors?.number ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="confirmDuplicate" className="size-4" /> Folosesc totuși acest număr
        </label>
      ) : null}
      <div>
        <SubmitButton pendingText="Se adaugă…">Adaugă în registru</SubmitButton>
      </div>
    </form>
  );
}

export function StartNumberForm({ kind, value }: { kind: string; value: number }) {
  const [state, action] = useActionState(setStartNumberAction.bind(null, kind), initialFormState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2" key={state.nonce ?? 0}>
      <Field name="startNumber" label="Număr de pornire" inputMode="numeric" defaultValue={String(value)} state={state} className="w-40" />
      <SubmitButton variant="outline">Salvează</SubmitButton>
      {state.message ? <span className="text-sm text-muted-foreground" role="status">{state.message}</span> : null}
    </form>
  );
}
