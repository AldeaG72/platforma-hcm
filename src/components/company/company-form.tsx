"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { initialFormState, type FormState } from "@/lib/form";

export type CompanyFormValues = {
  name: string;
  registeredOffice: string;
  tradeRegisterNo: string;
  cui: string;
  legalRepName: string;
  legalRepTitle: string;
  directorName: string | null;
  competentCourt: string | null;
};

export function CompanyForm({
  action,
  defaults,
  submitLabel,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  defaults?: CompanyFormValues;
  submitLabel: string;
}) {
  const [state, formAction] = useActionState(action, initialFormState);
  const d = (k: keyof CompanyFormValues) => defaults?.[k] ?? "";
  return (
    <form action={formAction} className="grid gap-5">
      <FormMessage state={state} />
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Identificare</legend>
        <Field name="name" label="Denumire" required state={state} defaultValue={d("name")} className="sm:col-span-2" />
        <Field name="cui" label="CUI" required state={state} defaultValue={d("cui")} hint="Cu sau fără prefixul RO." />
        <Field name="tradeRegisterNo" label="Nr. Registrul Comerțului" required state={state} defaultValue={d("tradeRegisterNo")} hint="Ex.: J40/1234/2020" />
        <Field name="registeredOffice" label="Sediu" required state={state} defaultValue={d("registeredOffice")} className="sm:col-span-2" />
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Reprezentare și documente</legend>
        <Field name="legalRepName" label="Reprezentant legal – nume" required state={state} defaultValue={d("legalRepName")} />
        <Field name="legalRepTitle" label="Reprezentant legal – calitate" required state={state} defaultValue={d("legalRepTitle")} hint="Ex.: Administrator" />
        <Field name="directorName" label="Director (aprobă cererile „Se aprobă”)" state={state} defaultValue={d("directorName")} />
        <Field name="competentCourt" label="Instanța competentă (pentru decizii)" state={state} defaultValue={d("competentCourt")} hint="Ex.: Tribunalul București" />
      </fieldset>
      <div>
        <SubmitButton>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
