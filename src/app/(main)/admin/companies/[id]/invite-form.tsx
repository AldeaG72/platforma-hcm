"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { initialFormState, type FormState } from "@/lib/form";

export function InviteHrForm({ action }: { action: (prev: FormState, formData: FormData) => Promise<FormState> }) {
  const [state, formAction] = useActionState(action, initialFormState);
  return (
    <form action={formAction} className="grid gap-3 rounded-md border bg-muted/40 p-4">
      <div className="text-sm font-semibold">Invită un utilizator HR</div>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="name" label="Nume și prenume" required state={state.ok ? undefined : state} />
        <Field name="email" label="Email" type="email" required state={state.ok ? undefined : state} />
      </div>
      <div>
        <SubmitButton pendingText="Se trimite…">Trimite invitația</SubmitButton>
      </div>
    </form>
  );
}
