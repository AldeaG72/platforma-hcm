"use client";

import { useActionState, useState } from "react";
import { CycleFields, WeekdayBoxes } from "@/components/timesheet/timesheet-actions";
import { Field, FormMessage, labelOptions, SelectField, SubmitButton } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";
import { SCHEDULE_KIND_LABELS } from "@/lib/personnel-labels";
import { createScheduleAction } from "../actions";

export function ScheduleForm() {
  const [state, action] = useActionState(createScheduleAction, initialFormState);
  const s = state.ok ? initialFormState : state;
  const [kind, setKind] = useState(s.values?.kind ?? "");
  return (
    <form action={action} className="grid gap-3 rounded-md border bg-muted/40 p-4" key={state.ok ? state.message : "f"}>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field name="name" label="Denumire" state={s} required placeholder="ex. L–V 8–16" />
        <SelectField name="kind" label="Tip" options={labelOptions(SCHEDULE_KIND_LABELS)} state={s} required value={kind} onChange={setKind} />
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
      {kind === "fixed" ? <WeekdayBoxes weekdays={[1, 2, 3, 4, 5]} state={s} /> : null}
      {kind === "shifts" ? <CycleFields cycle="" cycleStart={null} state={s} /> : null}
      {kind === "individual" ? <p className="text-xs text-muted-foreground">Orele se completează lunar în pontaj, de manager sau de HR.</p> : null}
      <div>
        <SubmitButton pendingText="Se adaugă…">Adaugă program</SubmitButton>
      </div>
    </form>
  );
}
