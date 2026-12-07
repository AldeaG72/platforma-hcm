"use client";

import { useActionState, useState } from "react";
import { Field, FormMessage, SelectField, SubmitButton, TextareaField } from "@/components/forms/form-parts";
import { SUSPENSION_REASONS } from "@/lib/employment-events";
import { initialFormState } from "@/lib/form";
import { suspendContractAction } from "../../../../actions";

export function SuspendForm({ personId, contractId }: { personId: string; contractId: string }) {
  const [state, action] = useActionState(suspendContractAction.bind(null, personId, contractId), initialFormState);
  const [code, setCode] = useState(state.values?.reasonCode ?? "");
  const reason = SUSPENSION_REASONS.find((r) => r.code === code);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <FormMessage state={state} />
      <SelectField
        name="reasonCode"
        label="Tip suspendare (temei legal)"
        options={SUSPENSION_REASONS.map((r) => ({ value: r.code, label: r.label }))}
        state={state}
        required
        value={code}
        onChange={setCode}
      />
      {reason && reason.code !== "other" ? <p className="text-sm text-muted-foreground">Temei: {reason.legal}</p> : null}
      {reason?.code === "other" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="title" label="Motivul (apare în decizie)" state={state} required placeholder="pe durata …" />
          <Field name="article" label="Articolul din Codul muncii" state={state} required placeholder="art. … alin. … lit. …" />
          <TextareaField name="legalBasis" label="Temeiul legal complet" state={state} required className="sm:col-span-2" />
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="startDate" label="Prima zi de suspendare" type="date" state={state} required />
        <Field name="plannedEndDate" label="Ultima zi (dacă se cunoaște)" type="date" state={state} hint="Fără dată: rămâne suspendat până la reluarea activității." />
        <Field name="requestNo" label="Nr. cererii salariatului" state={state} />
        <Field name="requestDate" label="Data cererii" type="date" state={state} />
      </div>
      <TextareaField name="note" label="Observații" state={state} />
      <div>
        <SubmitButton pendingText="Se salvează…">Salvează suspendarea</SubmitButton>
      </div>
    </form>
  );
}
