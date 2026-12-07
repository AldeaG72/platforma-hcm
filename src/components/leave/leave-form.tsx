"use client";

import { useActionState, useMemo, useState } from "react";
import { submitLeaveAction } from "@/app/(main)/app/leave/actions";
import { Field, FieldErrors, FormMessage, SelectField, SubmitButton, TextareaField, toOptions } from "@/components/forms/form-parts";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialFormState } from "@/lib/form";
import type { HolidayOverride } from "@/lib/holidays";
import { countLeaveDays, RELATIONS } from "@/lib/leave";
import { holidayChecker } from "@/lib/working-days";

type FormData = {
  contracts: { id: string; label: string; startDate: string; years: Record<number, { availableToday: number; remainingYear: number; pending: number }> }[];
  types: { id: string; key: string; name: string; kind: "annual" | "none" | "event"; unit: "working" | "calendar"; eventDays: number | null; documentRequired: boolean; documentLabel: string | null; relation: "death_1" | "death_2" | "child" | null }[];
  overrides: HolidayOverride[];
};

const plural = (n: number) => `${n} ${n === 1 ? "zi" : "zile"}`;

/**
 * New leave request. The number of days and the balance after the request are
 * computed here while typing; the server counts again and decides.
 */
export function LeaveRequestForm({ data, byHr, today, defaultType }: { data: FormData; byHr: boolean; today: string; defaultType?: string }) {
  const [state, action] = useActionState(submitLeaveAction, initialFormState);
  const v = state.values ?? {};
  const [contractId, setContractId] = useState(v.contractId ?? data.contracts[0]?.id ?? "");
  const [typeId, setTypeId] = useState(v.leaveTypeId ?? data.types.find((t) => t.key === (defaultType ?? "co"))?.id ?? "");
  const [start, setStart] = useState(v.startDate ?? "");
  const [end, setEnd] = useState(v.endDate ?? "");
  const isHoliday = useMemo(() => holidayChecker(data.overrides), [data.overrides]);
  const type = data.types.find((t) => t.id === typeId);
  const contract = data.contracts.find((c) => c.id === contractId);
  const days = type && start && end && end >= start ? countLeaveDays(start, end, type.unit, isHoliday) : 0;

  let preview: { text: string; tone: "info" | "warning" | "destructive" } | null = null;
  if (type && days) {
    if (type.kind === "annual" && contract) {
      const year = Number(start.slice(0, 4));
      const b = contract.years[year];
      if (start.slice(0, 4) !== end.slice(0, 4)) preview = { text: "Concediul de odihnă se cere separat pentru fiecare an.", tone: "destructive" };
      else if (b) {
        const left = b.remainingYear - b.pending - days;
        const now = b.availableToday - b.pending - days;
        if (left < 0) preview = { text: `${plural(days)} lucrătoare. Depășește zilele rămase pe ${year} (${Math.max(0, b.remainingYear - b.pending)}).`, tone: "destructive" };
        else if (now < 0 && year === Number(today.slice(0, 4))) preview = { text: `${plural(days)} lucrătoare. Sold după cerere: ${now} – sold negativ (concediu luat în avans față de zilele acumulate până azi). Rămân ${left} pe tot anul.`, tone: "warning" };
        else preview = { text: `${plural(days)} lucrătoare. Sold după cerere: ${year === Number(today.slice(0, 4)) ? now : left} ${year === Number(today.slice(0, 4)) ? "disponibile azi" : `rămase pe ${year}`}; ${left} pe tot anul.`, tone: "info" };
      } else preview = { text: `${plural(days)} lucrătoare.`, tone: "info" };
    } else if (type.kind === "event" && type.eventDays && days > type.eventDays) {
      preview = { text: `${plural(days)}: depășește maximul de ${plural(type.eventDays)} pentru ${type.name.toLowerCase()}.`, tone: "destructive" };
    } else {
      preview = { text: `${plural(days)} ${type.unit === "calendar" ? "calendaristice" : "lucrătoare"}.`, tone: "info" };
    }
  } else if (type && start && end && end >= start) {
    preview = { text: "Perioada nu conține nicio zi lucrătoare.", tone: "destructive" };
  }

  if (!data.contracts.length) return <Alert variant="warning">Nu există un contract în vigoare pentru care să se ceară concediu.</Alert>;

  const fieldErr = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4">
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        {data.contracts.length > 1 ? (
          <SelectField name="contractId" label="Contract" options={data.contracts.map((c) => ({ value: c.id, label: c.label }))} value={contractId} onChange={setContractId} state={state} placeholder={null} required />
        ) : (
          <input type="hidden" name="contractId" value={contractId} />
        )}
        <SelectField
          name="leaveTypeId"
          label="Tipul concediului"
          options={data.types.map((t) => ({ value: t.id, label: t.kind === "event" && t.eventDays ? `${t.name} (${plural(t.eventDays)})` : t.name }))}
          value={typeId}
          onChange={setTypeId}
          state={state}
          required
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="startDate" label="De la" type="date" value={start} onChange={(e) => setStart(e.target.value)} state={state} required />
        <Field name="endDate" label="Până la (inclusiv)" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} state={state} required />
      </div>
      {preview ? (
        <Alert variant={preview.tone} aria-live="polite">
          {preview.text}
        </Alert>
      ) : null}
      {type?.kind === "event" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {type.relation ? <SelectField name="eventRelation" label={type.relation === "child" ? "Copilul" : "Gradul de rudenie"} options={toOptions(RELATIONS[type.relation])} state={state} required /> : null}
          <Field name="eventDate" label="Data evenimentului" type="date" state={state} required hint="Data nașterii, a căsătoriei, a decesului etc." />
        </div>
      ) : null}
      {type?.key === "cm" ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field name="sickSeries" label="Seria certificatului" state={state} required />
          <Field name="sickNumber" label="Numărul certificatului" state={state} required inputMode="numeric" />
          <Field name="sickCode" label="Codul de indemnizație" state={state} hint="De pe certificat (ex. 01)" sensitive />
        </div>
      ) : null}
      {type?.documentRequired ? (
        <div className="grid gap-1.5">
          <Label htmlFor="f-file">
            {type.documentLabel ?? "Document justificativ"} (scan sau fotografie)
            {!byHr ? <span className="text-destructive"> *</span> : null}
          </Label>
          <Input id="f-file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" required={!byHr} aria-invalid={fieldErr.file ? true : undefined} />
          <p className="text-xs text-muted-foreground">
            PDF, JPG sau PNG, maximum 10 MB. Documentul ajunge în dosarul angajatului.
            {type.key === "cm" ? " Originalul certificatului se predă la HR până pe data de 5 a lunii următoare." : ""}
          </p>
          <FieldErrors errors={fieldErr.file} />
        </div>
      ) : null}
      <TextareaField name="note" label="Observații" state={state} />
      {byHr ? <p className="text-xs text-muted-foreground">Concediul introdus de HR pentru un angajat este înregistrat direct ca aprobat.</p> : null}
      <div>
        <SubmitButton pendingText="Se trimite…">{byHr ? "Înregistrează concediul" : "Trimite cererea"}</SubmitButton>
      </div>
    </form>
  );
}
