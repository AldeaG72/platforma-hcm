"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton, TextareaField } from "@/components/forms/form-parts";
import { LIQUIDATION_CHECKLIST, LIQUIDATION_DEBTS } from "@/lib/employment-events";
import { initialFormState } from "@/lib/form";
import { updateLiquidationAction } from "../../../../actions";

type Liquidation = {
  leaveDue: number;
  leaveTaken: number;
  leaveToCompensate: number;
  unpaidLeaveDays: number;
  unexcusedAbsenceDays: number;
  sickLeaveDays: number;
  note: string | null;
  debts: Record<string, string>;
  checklist: Record<string, boolean>;
};

export function LiquidationForm({ personId, terminationId, values }: { personId: string; terminationId: string; values: Liquidation }) {
  const [state, action] = useActionState(updateLiquidationAction.bind(null, personId, terminationId), initialFormState);
  const num = (k: keyof Liquidation) => String(values[k] ?? "");
  const done = LIQUIDATION_CHECKLIST.filter((c) => values.checklist[c.key]).length;
  return (
    <form action={action} className="grid gap-5" key={state.nonce ?? 0}>
      <FormMessage state={state} />
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">
          Lista de verificare ({done}/{LIQUIDATION_CHECKLIST.length})
        </legend>
        {LIQUIDATION_CHECKLIST.map((c) => (
          <label key={c.key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name={`check_${c.key}`} defaultChecked={values.checklist[c.key]} className="size-4" />
            {c.label}
          </label>
        ))}
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-medium">Debite neachitate (lei) – completate de HR</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {LIQUIDATION_DEBTS.map((d) => (
            <Field key={d.key} name={d.key} label={d.label} inputMode="decimal" defaultValue={values.debts[d.key] ?? ""} state={state} />
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-medium">Concedii și absențe în anul încetării</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field name="leaveDue" label="CO cuvenit" type="number" min={0} defaultValue={num("leaveDue")} state={state} />
          <Field name="leaveTaken" label="CO efectuat" type="number" min={0} defaultValue={num("leaveTaken")} state={state} />
          <Field name="leaveToCompensate" label="Zile CO de compensat" type="number" min={0} defaultValue={num("leaveToCompensate")} state={state} />
          <Field name="unpaidLeaveDays" label="Concediu fără plată" type="number" min={0} defaultValue={num("unpaidLeaveDays")} state={state} />
          <Field name="unexcusedAbsenceDays" label="Absențe nemotivate" type="number" min={0} defaultValue={num("unexcusedAbsenceDays")} state={state} />
          <Field name="sickLeaveDays" label="Concediu medical" type="number" min={0} defaultValue={num("sickLeaveDays")} state={state} />
        </div>
      </fieldset>
      <TextareaField name="note" label="Observații" defaultValue={values.note} state={state} />
      <div>
        <SubmitButton>Salvează lichidarea</SubmitButton>
      </div>
    </form>
  );
}
