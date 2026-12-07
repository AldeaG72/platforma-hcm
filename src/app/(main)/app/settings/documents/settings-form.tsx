"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton, TextareaField } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";
import { DOCUMENT_SETTINGS } from "@/lib/template-catalog";
import { saveDocumentSettingsAction } from "../actions";

export function DocumentSettingsForm({ values }: { values: Record<string, string> }) {
  const [state, action] = useActionState(saveDocumentSettingsAction, initialFormState);
  return (
    <form action={action} className="grid gap-4" key={state.nonce ?? 0}>
      <FormMessage state={state} />
      <div className="grid gap-4 md:grid-cols-2">
        {DOCUMENT_SETTINGS.map((s) =>
          s.long ? (
            <TextareaField key={s.key} name={s.key} label={s.label} defaultValue={state.values?.[s.key] ?? values[s.key]} state={state} />
          ) : (
            <Field key={s.key} name={s.key} label={s.label} defaultValue={state.values?.[s.key] ?? values[s.key]} state={state} />
          ),
        )}
      </div>
      <div>
        <SubmitButton>Salvează valorile</SubmitButton>
      </div>
    </form>
  );
}
