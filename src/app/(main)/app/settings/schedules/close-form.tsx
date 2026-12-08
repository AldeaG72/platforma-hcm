"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";
import { timesheetSettingAction } from "./actions";

export function TimesheetCloseForm({ day }: { day: number | null }) {
  const [state, action] = useActionState(timesheetSettingAction, initialFormState);
  return (
    <form action={action} className="grid gap-3">
      <FormMessage state={state} />
      <Field
        name="managerCloseDay"
        label="Ziua din luna următoare în care se închide pontajul pentru manageri"
        type="number"
        min={1}
        max={28}
        defaultValue={day ? String(day) : ""}
        state={state}
        className="sm:max-w-md"
        hint="De exemplu 3: pontajul lunii mai se închide pe 3 iunie. Lăsați gol pentru a nu-l închide automat."
      />
      <div>
        <SubmitButton>Salvează</SubmitButton>
      </div>
    </form>
  );
}
