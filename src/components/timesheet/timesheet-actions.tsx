"use client";

import { useActionState } from "react";
import { Field, FormMessage, SelectField, SubmitButton, TextareaField } from "@/components/forms/form-parts";
import { Alert } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/input";
import { initialFormState, type FormState } from "@/lib/form";
import { WEEKDAY_SHORT } from "@/lib/timesheet";

type ValidateState = FormState & { warnings?: string[] };

/** HR validates the month; open warnings are shown first and need a second confirmation. */
export function ValidateForm({ action }: { action: (prev: ValidateState, fd: FormData) => Promise<ValidateState> }) {
  const [state, formAction] = useActionState(action, initialFormState as ValidateState);
  return (
    <form action={formAction} className="grid gap-2">
      {state.message && state.ok ? <Alert variant="success">{state.message}</Alert> : null}
      {state.message && !state.ok ? (
        <Alert variant="destructive">
          <p>{state.message}</p>
          {state.warnings?.length ? (
            <ul className="mt-1 list-disc pl-5 text-sm">
              {state.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      {state.warnings?.length ? <input type="hidden" name="confirm" value="1" /> : null}
      <div>
        <SubmitButton pendingText="Se validează…">{state.warnings?.length ? "Validez totuși" : "Validează pontajul lunii"}</SubmitButton>
      </div>
      <p className="text-xs text-muted-foreground">După validare luna se blochează pentru manageri; corecturile ulterioare se fac doar de HR, cu motiv, și rămân în istoric.</p>
    </form>
  );
}

export function VariableForm({
  action,
  contracts,
  types,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  contracts: { id: string; label: string }[];
  types: { id: string; name: string }[];
}) {
  const [state, formAction] = useActionState(action, initialFormState);
  const s = state.ok ? initialFormState : state;
  return (
    <form action={formAction} className="grid gap-3" key={state.ok ? state.nonce : "f"}>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1.3fr_1fr_2fr]">
        <SelectField name="contractId" label="Angajat" options={contracts.map((c) => ({ value: c.id, label: c.label }))} state={s} required />
        <SelectField name="variableTypeId" label="Tip" options={types.map((t) => ({ value: t.id, label: t.name }))} state={s} required />
        <Field name="amount" label="Sumă (lei)" inputMode="decimal" state={s} required />
        <Field name="note" label="Observații" state={s} />
      </div>
      <div>
        <SubmitButton pendingText="Se adaugă…">Adaugă</SubmitButton>
      </div>
    </form>
  );
}

type ImportState = FormState & { issues?: { row: number; message: string }[] };

export function ImportVariablesForm({ action }: { action: (prev: ImportState, fd: FormData) => Promise<ImportState> }) {
  const [state, formAction] = useActionState(action, initialFormState as ImportState);
  return (
    <form action={formAction} className="grid gap-3" key={state.ok ? state.nonce : "f"}>
      {state.message ? (
        <Alert variant={state.ok ? "success" : "destructive"}>
          <p>{state.message}</p>
          {state.issues?.length ? (
            <ul className="mt-1 list-disc pl-5 text-sm">
              {state.issues.map((i) => (
                <li key={`${i.row}-${i.message}`}>
                  Rândul {i.row}: {i.message}
                </li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="f-var-file">Fișierul Excel completat</Label>
        <input id="f-var-file" name="file" type="file" accept=".xlsx" required className="text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5" />
      </div>
      <div>
        <SubmitButton pendingText="Se importă…" variant="outline">
          Importă
        </SubmitButton>
      </div>
      <p className="text-xs text-muted-foreground">Se importă toate rândurile sau niciunul: dacă un rând are o problemă, platforma le arată pe toate și nu salvează nimic.</p>
    </form>
  );
}

export function VariableTypeForm({ action }: { action: (prev: FormState, fd: FormData) => Promise<FormState> }) {
  const [state, formAction] = useActionState(action, initialFormState);
  const s = state.ok ? initialFormState : state;
  return (
    <form action={formAction} className="grid gap-3 rounded-md border bg-muted/40 p-4" key={state.ok ? state.nonce : "f"}>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field name="name" label="Denumire" state={s} required placeholder="ex. Primă de Crăciun" />
        <SelectField
          name="kind"
          label="Tip"
          options={[
            { value: "earning", label: "Venit" },
            { value: "deduction", label: "Reținere" },
          ]}
          state={s}
          required
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="inBonusDecision" defaultChecked={s.values?.inBonusDecision === "on"} /> Intră în decizia de primă
      </label>
      <div>
        <SubmitButton pendingText="Se adaugă…">Adaugă tip</SubmitButton>
      </div>
    </form>
  );
}

/** Working days of a fixed schedule, or the cycle of a shift schedule. */
export function SchedulePatternForm({
  action,
  kind,
  weekdays,
  cycle,
  cycleStart,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  kind: "fixed" | "shifts" | "individual";
  weekdays: number[];
  cycle: string;
  cycleStart: string | null;
}) {
  const [state, formAction] = useActionState(action, initialFormState);
  if (kind === "individual") return <p className="text-xs text-muted-foreground">Programul individual se completează lunar, în pontaj, de manager sau de HR.</p>;
  return (
    <form action={formAction} className="grid gap-2" key={state.nonce ?? "f"}>
      <FormMessage state={state} />
      {kind === "fixed" ? <WeekdayBoxes weekdays={weekdays} state={state} /> : <CycleFields cycle={cycle} cycleStart={cycleStart} state={state} />}
      <div>
        <SubmitButton variant="outline" pendingText="Se salvează…">
          Salvează modelul
        </SubmitButton>
      </div>
    </form>
  );
}

export function WeekdayBoxes({ weekdays, state }: { weekdays: number[]; state?: FormState }) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="text-sm font-medium">Zile de lucru</legend>
      <div className="flex flex-wrap gap-3">
        {WEEKDAY_SHORT.map((label, i) => {
          const d = i + 1;
          const checked = state?.values ? state.values[`wd_${d}`] === "on" : weekdays.includes(d);
          return (
            <label key={d} className="flex items-center gap-1 text-sm">
              <input type="hidden" name={`wd_${d}`} value="off" />
              <input type="checkbox" name={`wd_${d}`} defaultChecked={checked} /> {label}
            </label>
          );
        })}
      </div>
      {state?.fieldErrors?.weekdays ? <p className="text-xs text-destructive">{state.fieldErrors.weekdays[0]}</p> : null}
    </fieldset>
  );
}

export function CycleFields({ cycle, cycleStart, state }: { cycle: string; cycleStart: string | null; state?: FormState }) {
  return (
    <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
      <div className="grid gap-1.5">
        <Label htmlFor="f-cycle">Ciclul turelor (o zi pe rând)</Label>
        <Textarea id="f-cycle" name="cycle" rows={5} defaultValue={state?.values?.cycle ?? cycle} placeholder={"07:00-19:00\n19:00-07:00\nL\nL"} aria-invalid={state?.fieldErrors?.cycle ? true : undefined} />
        <p className="text-xs text-muted-foreground">„07:00-19:00” = tură cu orele calculate; „8” = 8 ore fără interval; „L” = liber.</p>
        {state?.fieldErrors?.cycle ? <p className="text-xs text-destructive">{state.fieldErrors.cycle[0]}</p> : null}
      </div>
      <Field name="cycleStart" label="Data primei zile din ciclu" type="date" defaultValue={cycleStart ?? ""} state={state} />
    </div>
  );
}

export function ReasonField({ state }: { state: FormState }) {
  return <TextareaField name="reason" label="Motiv" state={state} required />;
}
