"use client";

import { useActionState } from "react";
import { Field, FormMessage, SelectField, SubmitButton, TextareaField } from "@/components/forms/form-parts";
import { initialFormState, type FormState } from "@/lib/form";
import { DEFAULT_CRITERIA, SCALE, type EvaluationCriterion } from "@/lib/performance";
import { cn } from "@/lib/utils";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

/** One 1–5 choice per criterion, as a radio group (keyboard friendly). */
function ScoreInput({ name, label, state }: { name: string; label: string; state: FormState }) {
  const errors = state.fieldErrors?.[name];
  const chosen = state.values?.[name];
  return (
    <fieldset className="grid gap-2" aria-invalid={errors ? true : undefined}>
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <label
            key={n}
            title={SCALE[n]}
            className={cn(
              "flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-md border px-3 text-sm font-medium transition-colors hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
            )}
          >
            <input type="radio" name={name} value={n} defaultChecked={chosen === String(n)} className="sr-only" />
            {n}
            <span className="sr-only"> – {SCALE[n]}</span>
          </label>
        ))}
      </div>
      {errors ? <p className="text-xs text-destructive">{errors[0]}</p> : null}
    </fieldset>
  );
}

function ScaleHint() {
  return (
    <p className="text-xs text-muted-foreground">
      {Object.entries(SCALE)
        .map(([n, l]) => `${n} = ${l.toLowerCase()}`)
        .join(" · ")}
    </p>
  );
}

export function CycleForm({ action, year }: { action: Action; year: number }) {
  const [state, formAction] = useActionState(action, initialFormState);
  return (
    <form action={formAction} className="grid gap-4">
      <FormMessage state={state} />
      <Field name="name" label="Denumire" required defaultValue={`Evaluare anuală ${year}`} state={state} />
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">Perioada evaluată</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field name="periodFrom" label="De la" type="date" required defaultValue={`${year}-01-01`} state={state} />
          <Field name="periodTo" label="Până la" type="date" required defaultValue={`${year}-12-31`} state={state} />
        </div>
      </fieldset>
      <Field name="dueOn" label="Termen de completare" type="date" required defaultValue={`${year + 1}-01-31`} state={state} className="sm:max-w-[calc(50%-0.375rem)]" />
      <TextareaField name="criteria" label="Criterii (câte unul pe rând, cel mult 12)" rows={6} required defaultValue={DEFAULT_CRITERIA.map((c) => c.label).join("\n")} state={state} />
      <p className="text-xs text-muted-foreground">Se creează câte o evaluare pentru fiecare contract activ în perioadă; evaluatorul este managerul din contract. Notele sunt de la 1 la 5.</p>
      <div>
        <SubmitButton>Pornește evaluarea</SubmitButton>
      </div>
    </form>
  );
}

export function SelfForm({ action, criteria }: { action: Action; criteria: EvaluationCriterion[] }) {
  const [state, formAction] = useActionState(action, initialFormState);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={formAction} className="grid gap-5">
      <FormMessage state={state} />
      <ScaleHint />
      {criteria.map((c) => (
        <ScoreInput key={c.key} name={`score_${c.key}`} label={c.label} state={state} />
      ))}
      <TextareaField name="comment" label="Comentariu (realizări, ce v-ar ajuta)" rows={4} state={state} />
      <p className="text-xs text-muted-foreground">După trimitere, autoevaluarea nu mai poate fi modificată și devine vizibilă evaluatorului.</p>
      <div>
        <SubmitButton>Trimite autoevaluarea</SubmitButton>
      </div>
    </form>
  );
}

export function ManagerForm({ action, criteria }: { action: Action; criteria: EvaluationCriterion[] }) {
  const [state, formAction] = useActionState(action, initialFormState);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={formAction} className="grid gap-5">
      <FormMessage state={state} />
      <ScaleHint />
      {criteria.map((c) => (
        <ScoreInput key={c.key} name={`score_${c.key}`} label={c.label} state={state} />
      ))}
      <ScoreInput name="overall" label="Calificativ general" state={state} />
      <TextareaField name="comment" label="Comentariul evaluatorului" rows={4} state={state} />
      <TextareaField name="goals" label="Obiective pentru perioada următoare" rows={3} state={state} />
      <p className="text-xs text-muted-foreground">După trimitere, evaluarea nu mai poate fi modificată și devine vizibilă angajatului.</p>
      <div>
        <SubmitButton>Trimite evaluarea</SubmitButton>
      </div>
    </form>
  );
}

export function AcknowledgeForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, initialFormState);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={formAction} className="grid gap-3">
      <FormMessage state={state} />
      <TextareaField name="comment" label="Comentariul dumneavoastră (opțional)" rows={3} state={state} />
      <div>
        <SubmitButton>Am luat la cunoștință</SubmitButton>
      </div>
    </form>
  );
}

export function EvaluatorForm({ action, people, current }: { action: Action; people: { id: string; name: string }[]; current: string | null }) {
  const [state, formAction] = useActionState(action, initialFormState);
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <SelectField name="evaluatorPersonId" label="Evaluator" options={people.map((p) => ({ value: p.id, label: p.name }))} defaultValue={current} placeholder="Alegeți" state={state} className="min-w-56" />
      <SubmitButton variant="outline">Schimbă</SubmitButton>
      {state.message ? <p className={cn("w-full text-xs", state.ok ? "text-success" : "text-destructive")}>{state.message}</p> : null}
    </form>
  );
}
