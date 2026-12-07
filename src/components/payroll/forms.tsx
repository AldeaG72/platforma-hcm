"use client";

import { useActionState } from "react";
import { Field, FormMessage, SelectField, SubmitButton, TextareaField } from "@/components/forms/form-parts";
import { Alert } from "@/components/ui/alert";
import { initialFormState, type FormState } from "@/lib/form";
import { cn } from "@/lib/utils";

export type ActionState = FormState & { issues?: string[] };
type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * A small form bound to a server action: shows the answer (and the list of
 * problems, e.g. the rows of a refused file) above its fields. The fields are
 * passed as children; their names go to the action.
 */
export function ActionForm({
  action,
  submit,
  pendingText,
  children,
  variant,
  className,
  inline,
  encType,
}: {
  action: Action;
  submit: string;
  pendingText?: string;
  children?: React.ReactNode;
  variant?: "default" | "outline" | "destructive" | "secondary";
  className?: string;
  inline?: boolean;
  encType?: "multipart/form-data";
}) {
  const [state, formAction] = useActionState(action, initialFormState as ActionState);
  return (
    <form action={formAction} className={cn("grid gap-2", className)} key={state.ok ? state.nonce : "f"} encType={encType}>
      <FormMessage state={state} />
      {state.issues?.length ? (
        <Alert variant="destructive">
          <ul className="list-disc pl-5 text-sm">
            {state.issues.slice(0, 50).map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
          {state.issues.length > 50 ? <p className="mt-1 text-xs">… și încă {state.issues.length - 50}.</p> : null}
        </Alert>
      ) : null}
      <div className={cn(inline ? "flex flex-wrap items-end gap-2" : "grid gap-2")}>
        {children}
        <div>
          <SubmitButton variant={variant} pendingText={pendingText ?? "Se trimite…"}>
            {submit}
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}

/** The employee's request form (SPEC §6.13): document type, purpose, period, copies. */
export function RequestForm({
  action,
  types,
  contracts,
}: {
  action: Action;
  types: { id: string; name: string; askPurpose: boolean; askPeriod: boolean }[];
  contracts: { id: string; label: string }[];
}) {
  const [state, formAction] = useActionState(action, initialFormState as ActionState);
  return (
    <form action={formAction} className="grid gap-3" key={state.ok ? state.nonce : "f"}>
      <FormMessage state={state} />
      <SelectField name="typeId" label="Documentul" options={types.map((t) => ({ value: t.id, label: t.name }))} state={state} required />
      {contracts.length > 1 ? <SelectField name="contractId" label="Contractul" options={contracts.map((c) => ({ value: c.id, label: c.label }))} state={state} required /> : null}
      <Field name="purpose" label="Scopul (unde vă trebuie)" state={state} placeholder="ex. pentru bancă, pentru medicul de familie" maxLength={300} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field name="periodFrom" label="Perioada: de la" type="date" state={state} hint="Doar pentru adeverințele de venit sau de stagiu." />
        <Field name="periodTo" label="până la" type="date" state={state} />
        <Field name="copies" label="Număr de exemplare" type="number" min={1} max={10} defaultValue="1" state={state} />
      </div>
      <TextareaField name="note" label="Observații" state={state} />
      <div>
        <SubmitButton pendingText="Se trimite…">Trimite solicitarea</SubmitButton>
      </div>
    </form>
  );
}
