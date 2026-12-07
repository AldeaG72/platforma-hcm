"use client";

import { useActionState, useState } from "react";
import { Field, FormMessage, SelectField, SubmitButton, TextareaField, type Option } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";
import type { ManualField } from "@/lib/template-catalog";
import type { GenerationSource } from "@/server/hr-documents";
import { generateDocumentAction } from "../../../actions";

type Props = {
  source: GenerationSource;
  manual: (ManualField & { value: string })[];
  registers: Option[];
  suggested: Record<string, number>;
  defaultRegister: string;
  defaultNumber: number | null;
};

export function GenerateForm({ source, manual, registers, suggested, defaultRegister, defaultNumber }: Props) {
  const [state, action] = useActionState(generateDocumentAction.bind(null, source), initialFormState);
  const [kind, setKind] = useState(state.values?.registerKind ?? defaultRegister);
  const [number, setNumber] = useState(state.values?.registerNumber ?? String(defaultNumber ?? (defaultRegister ? suggested[defaultRegister] : "")));
  const duplicate = Boolean(state.fieldErrors?.registerNumber);
  return (
    <form action={action} className="grid gap-5" noValidate>
      <FormMessage state={state} />
      {manual.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {manual.map((f) =>
            f.long ? (
              <TextareaField key={f.key} name={`m_${f.key}`} label={f.label} defaultValue={f.value} required={f.required} state={state} className="sm:col-span-2" />
            ) : (
              <Field key={f.key} name={`m_${f.key}`} label={f.label} type={f.date ? "date" : "text"} defaultValue={f.value} required={f.required} hint={f.hint} state={state} />
            ),
          )}
        </div>
      ) : null}
      <fieldset className="grid gap-3 rounded-md border p-4">
        <legend className="px-1 text-sm font-medium">Înregistrare în registru (opțional)</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            name="registerKind"
            label="Registru"
            options={registers}
            placeholder="— nu se înregistrează —"
            value={kind}
            onChange={(k) => {
              setKind(k);
              if (k) setNumber(String(suggested[k] ?? ""));
            }}
          />
          {kind ? (
            <Field
              name="registerNumber"
              label="Număr de înregistrare"
              inputMode="numeric"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              hint={`Propus: ${suggested[kind] ?? 1} (ultimul număr folosit + 1)`}
              state={state}
            />
          ) : null}
        </div>
        {kind && duplicate ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="confirmDuplicate" className="size-4" /> Folosesc totuși acest număr
          </label>
        ) : null}
      </fieldset>
      <div>
        <SubmitButton pendingText="Se generează…">Generează documentul</SubmitButton>
      </div>
    </form>
  );
}
