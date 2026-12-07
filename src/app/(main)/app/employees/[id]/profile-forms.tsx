"use client";

import { useActionState } from "react";
import { Field, FieldErrors, FormMessage, SelectField, SubmitButton, toOptions, type Option } from "@/components/forms/form-parts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialFormState } from "@/lib/form";
import { DEPENDENT_RELATIONS } from "@/lib/personnel-labels";
import { addDependentAction, endSuspensionAction, uploadDocumentAction } from "../actions";

export function DependentForm({ personId }: { personId: string }) {
  const [state, action] = useActionState(addDependentAction.bind(null, personId), initialFormState);
  const s = state.ok ? initialFormState : state;
  return (
    <form action={action} className="grid gap-3 rounded-md border bg-muted/40 p-4" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field name="name" label="Nume și prenume" state={s} required className="lg:col-span-2" />
        <Field name="cnp" label="CNP" state={s} inputMode="numeric" maxLength={13} />
        <SelectField name="relation" label="Relație" options={toOptions(DEPENDENT_RELATIONS)} state={s} required />
        <Field name="fromDate" label="De la" type="date" state={s} required />
        <Field name="toDate" label="Până la (opțional)" type="date" state={s} />
      </div>
      <div>
        <SubmitButton pendingText="Se adaugă…">Adaugă persoana în întreținere</SubmitButton>
      </div>
    </form>
  );
}

export function UploadForm({ personId, categories }: { personId: string; categories: Option[] }) {
  const [state, action] = useActionState(uploadDocumentAction.bind(null, personId), initialFormState);
  const s = state.ok ? initialFormState : state;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Încarcă un document în dosar</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-3" key={state.ok ? state.message : "upload"}>
          <FormMessage state={state} />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="grid gap-1.5 lg:col-span-2">
              <Label htmlFor="f-file">
                Fișier (PDF, JPG, PNG, DOCX, max. 10 MB)<span className="text-destructive"> *</span>
              </Label>
              <Input id="f-file" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.docx" required />
              <FieldErrors errors={s.fieldErrors?.file} />
            </div>
            <SelectField name="categoryId" label="Categorie" options={categories} state={s} required />
            <Field name="expiresOn" label="Expiră la (opțional)" type="date" state={s} hint="Ex.: fișa de aptitudine." />
            <Field name="title" label="Titlu (opțional)" state={s} className="sm:col-span-2" />
          </div>
          <div>
            <SubmitButton pendingText="Se încarcă…">Încarcă</SubmitButton>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function ResumeForm({ personId, contractId, suspensionId, defaultDate }: { personId: string; contractId: string; suspensionId: string; defaultDate: string }) {
  const [state, action] = useActionState(endSuspensionAction.bind(null, personId, contractId, suspensionId), initialFormState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2" key={state.nonce ?? 0}>
      <Field name="resumedOn" label="Prima zi de reluare a activității" type="date" defaultValue={defaultDate} state={state} />
      <SubmitButton variant="outline">Salvează reluarea</SubmitButton>
    </form>
  );
}
