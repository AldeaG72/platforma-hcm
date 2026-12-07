"use client";

import { useActionState } from "react";
import {
  cancelAction,
  carryoverAction,
  correctionAction,
  createAccountAction,
  decideAction,
  originalAction,
  resolveCorrectionAction,
} from "@/app/(main)/app/leave/actions";
import { Field, FormMessage, SubmitButton, TextareaField } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";

/** Approve (optional note) or reject (reason required). */
export function DecisionForm({ requestId, isCancel, compact }: { requestId: string; isCancel: boolean; compact?: boolean }) {
  const [approveState, approve] = useActionState(decideAction.bind(null, requestId, "approve"), initialFormState);
  const [rejectState, reject] = useActionState(decideAction.bind(null, requestId, "reject"), initialFormState);
  const done = approveState.ok || rejectState.ok;
  if (done) return <FormMessage state={approveState.ok ? approveState : rejectState} />;
  return (
    <div className={compact ? "grid gap-2" : "grid gap-4 sm:grid-cols-2"}>
      <form action={approve} className="grid gap-2">
        <FormMessage state={approveState} />
        {!compact ? <TextareaField name="reason" label="Observație (opțional)" state={approveState} /> : null}
        <div>
          <SubmitButton pendingText="Se aprobă…">{isCancel ? "Aprob anularea" : "Aprob"}</SubmitButton>
        </div>
      </form>
      <form action={reject} className="grid gap-2">
        <FormMessage state={rejectState} />
        <TextareaField name="reason" label={isCancel ? "Motivul respingerii anulării" : "Motivul respingerii"} state={rejectState} required />
        <div>
          <SubmitButton variant="destructive" pendingText="Se respinge…">
            Resping
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}

/** Cancel a leave: withdraw a request, ask to cancel the days not taken, or (HR) cancel with a reason. */
export function CancelForm({ requestId, mode, earliest, endDate, startDate }: { requestId: string; mode: "withdraw" | "employee" | "hr"; earliest: string | null; endDate: string; startDate: string }) {
  const [state, action] = useActionState(cancelAction.bind(null, requestId), initialFormState);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="grid gap-3">
      <FormMessage state={state} />
      {mode !== "withdraw" ? (
        <Field
          name="cancelFrom"
          label="Anulez începând cu"
          type="date"
          defaultValue={mode === "hr" ? startDate : (earliest ?? "")}
          min={mode === "employee" ? (earliest ?? undefined) : startDate}
          max={endDate}
          state={state}
          hint={mode === "employee" ? "Doar zilele neefectuate. Data de început = anulare completă." : "Data de început = anulare completă; altă dată = anulare parțială."}
          className="max-w-xs"
        />
      ) : null}
      <TextareaField name="reason" label={mode === "hr" ? "Motivul anulării" : "Motiv (opțional)"} state={state} required={mode === "hr"} />
      <div>
        <SubmitButton variant="outline" pendingText="Se trimite…">
          {mode === "withdraw" ? "Retrag cererea" : mode === "employee" ? "Cer anularea" : "Anulează concediul"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function OriginalForm({ requestId, today }: { requestId: string; today: string }) {
  const [state, action] = useActionState(originalAction.bind(null, requestId), initialFormState);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <Field name="receivedOn" label="Original primit la" type="date" defaultValue={today} state={state} className="w-48" />
      <SubmitButton variant="outline">Înregistrează originalul</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function CarryoverForm({ personId, contractId, year, days, expiresOn }: { personId: string; contractId: string; year: number; days: number; expiresOn: string | null }) {
  const [state, action] = useActionState(carryoverAction.bind(null, personId, contractId, year), initialFormState);
  return (
    <form action={action} className="mt-4 grid gap-2 rounded-md border bg-muted/40 p-3" key={state.nonce ?? 0}>
      <p className="text-sm font-medium">Zile reportate în {year}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field name="carryoverDays" label="Zile" inputMode="numeric" defaultValue={String(days)} state={state} className="w-24" />
        <Field name="carryoverExpiresOn" label="Valabile până la" type="date" defaultValue={expiresOn ?? ""} state={state} className="w-48" hint="Gol = regula firmei" />
        <SubmitButton variant="outline">Salvează</SubmitButton>
      </div>
      {state.message ? (
        <p className="text-sm text-muted-foreground" role="status">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

export function AccountForm({ personId, defaultEmail }: { personId: string; defaultEmail: string }) {
  const [state, action] = useActionState(createAccountAction.bind(null, personId), initialFormState);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="grid gap-2">
      <FormMessage state={state} />
      <div className="flex flex-wrap items-end gap-2">
        <Field name="email" label="Emailul angajatului" type="email" defaultValue={defaultEmail} state={state} className="min-w-64 flex-1" required />
        <SubmitButton pendingText="Se creează…">Creează cont și trimite invitația</SubmitButton>
      </div>
    </form>
  );
}

export function CorrectionForm() {
  const [state, action] = useActionState(correctionAction, initialFormState);
  return (
    <form action={action} className="grid gap-3" key={state.ok ? state.nonce : "f"}>
      <FormMessage state={state} />
      <TextareaField name="message" label="Ce date trebuie corectate?" rows={3} state={state.ok ? initialFormState : state} required />
      <div>
        <SubmitButton pendingText="Se trimite…">Trimite către HR</SubmitButton>
      </div>
    </form>
  );
}

export function ResolveCorrectionForm({ id }: { id: string }) {
  const [okState, resolve] = useActionState(resolveCorrectionAction.bind(null, id, "resolved"), initialFormState);
  const [noState, reject] = useActionState(resolveCorrectionAction.bind(null, id, "rejected"), initialFormState);
  if (okState.ok || noState.ok) return <FormMessage state={okState.ok ? okState : noState} />;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <form action={resolve} className="grid gap-2">
        <TextareaField name="response" label="Răspuns (opțional)" state={okState} />
        <div>
          <SubmitButton variant="outline">Am corectat</SubmitButton>
        </div>
      </form>
      <form action={reject} className="grid gap-2">
        <FormMessage state={noState} />
        <TextareaField name="response" label="De ce nu se corectează" state={noState} required />
        <div>
          <SubmitButton variant="outline">Resping</SubmitButton>
        </div>
      </form>
    </div>
  );
}
