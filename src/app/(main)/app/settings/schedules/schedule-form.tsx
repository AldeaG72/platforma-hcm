"use client";

import { useActionState } from "react";
import { Field, FormMessage, labelOptions, SelectField, SubmitButton } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";
import { SCHEDULE_KIND_LABELS } from "@/lib/personnel-labels";
import { createScheduleAction } from "../actions";

export function ScheduleForm() {
  const [state, action] = useActionState(createScheduleAction, initialFormState);
  const s = state.ok ? initialFormState : state;
  return (
    <form action={action} className="grid gap-3 rounded-md border bg-muted/40 p-4" key={state.ok ? state.message : "f"}>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field name="name" label="Denumire" state={s} required placeholder="ex. L–V 8–16" />
        <SelectField name="kind" label="Tip" options={labelOptions(SCHEDULE_KIND_LABELS)} state={s} required />
        <Field name="hoursPerDay" label="Ore pe zi / tură" type="number" min={1} max={24} state={s} required defaultValue="8" />
        <Field name="description" label="Descriere" state={s} placeholder="ex. 12/24, start ciclu 01.01" />
      </div>
      <p className="text-xs text-muted-foreground">Pentru programul fix, intervalul orar și pauza apar în contract și în actele adiționale.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field name="startTime" label="Început (fix)" type="time" state={s} />
        <Field name="endTime" label="Sfârșit (fix)" type="time" state={s} />
        <Field name="breakMinutes" label="Pauză de masă (minute)" type="number" min={0} max={240} state={s} />
        <Field name="workDays" label="Zile de lucru" state={s} placeholder="luni până vineri" />
      </div>
      <div>
        <SubmitButton pendingText="Se adaugă…">Adaugă program</SubmitButton>
      </div>
    </form>
  );
}
