"use client";

import { useState } from "react";
import { Field, FormSection, labelOptions, SelectField, toOptions, type Option } from "@/components/forms/form-parts";
import type { FormState } from "@/lib/form";
import { DURATION_LABELS, FUNCTION_TYPE_LABELS, NORM_LABELS, WORK_MODE_LABELS } from "@/lib/personnel-labels";
import { probationRule } from "@/lib/probation";

export type ContractOptions = {
  departments: Option[];
  teams: (Option & { departmentId: string })[];
  workPoints: Option[];
  costCenters: Option[];
  schedules: Option[];
  managers: Option[];
  fixedTermReasons: string[];
};

type Values = Record<string, string | number | null | undefined>;

/**
 * Contract fields shared by "new employee", "new contract" and "change contract".
 * `mode = "change"` hides the identification fields (number, date, marca, start)
 * that are not changed through an addendum, and asks for the date it applies from.
 */
export function ContractFields({ state, options, defaults = {}, mode }: { state: FormState; options: ContractOptions; defaults?: Values; mode: "new" | "change" }) {
  // A new contract in a company with a single schedule / work point gets it preselected.
  const only = (list: { value: string }[]) => (mode === "new" && list.length === 1 ? list[0].value : undefined);
  const v = (k: string) => state.values?.[k] ?? (defaults[k] === null || defaults[k] === undefined ? undefined : String(defaults[k]));
  const [duration, setDuration] = useState(v("durationType") ?? "indefinite");
  const [norm, setNorm] = useState(v("normType") ?? "full");
  const [fn, setFn] = useState(v("functionType") ?? "execution");
  const [dept, setDept] = useState(v("departmentId") ?? "");
  const [start, setStart] = useState(v("startDate") ?? "");
  const [end, setEnd] = useState(v("endDate") ?? "");

  let probationHint = "Lăsați gol pentru maximul legal.";
  try {
    if (start && (duration === "indefinite" || end)) {
      const rule = probationRule({ durationType: duration as "indefinite" | "fixed", functionType: fn as "execution" | "management", startDate: start, endDate: end || null });
      probationHint = `${rule.label} Data de final se calculează automat.`;
    }
  } catch {
    // incomplete dates – keep the generic hint
  }
  const teams = options.teams.filter((t) => !dept || t.departmentId === dept);

  return (
    <>
      {mode === "change" ? (
        <FormSection title="Aplicare" description="Modificările de clauze ale contractului (salariu, funcție, program, loc și mod de lucru etc.) primesc automat număr de act adițional; cele cu aceeași dată intră în același act.">
          <Field name="effectiveDate" label="Data aplicării" type="date" state={state} required defaultValue={v("effectiveDate")} />
          <Field name="reason" label="Motiv" state={state} defaultValue={v("reason")} className="sm:col-span-2" />
        </FormSection>
      ) : (
        <FormSection title="Contract">
          <Field name="number" label="Nr. contract" state={state} required defaultValue={v("number")} />
          <Field name="signedOn" label="Data contractului" type="date" state={state} required defaultValue={v("signedOn")} />
          <Field name="employeeNo" label="Marca" state={state} required defaultValue={v("employeeNo")} hint="Marca ține de contract, nu de persoană." />
          <Field name="startDate" label="Data începerii activității" type="date" state={state} required defaultValue={v("startDate")} onChange={(e) => setStart(e.target.value)} />
        </FormSection>
      )}
      <FormSection title="Durată și funcție">
        <SelectField name="durationType" label="Durata" options={labelOptions(DURATION_LABELS)} state={state} required placeholder={null} value={duration} onChange={setDuration} />
        {duration === "fixed" ? (
          <>
            <Field name="endDate" label="Data de final" type="date" state={state} required defaultValue={v("endDate")} onChange={(e) => setEnd(e.target.value)} />
            <SelectField name="fixedTermReason" label="Temeiul duratei determinate" options={toOptions(options.fixedTermReasons)} state={state} required defaultValue={v("fixedTermReason")} />
          </>
        ) : null}
        <Field name="jobTitle" label="Funcție" state={state} required defaultValue={v("jobTitle")} />
        <Field name="corCode" label="Cod COR" state={state} required defaultValue={v("corCode")} inputMode="numeric" maxLength={6} hint="6 cifre, din nomenclatorul COR." />
        <SelectField name="functionType" label="Tip funcție" options={labelOptions(FUNCTION_TYPE_LABELS)} state={state} required placeholder={null} value={fn} onChange={setFn} />
      </FormSection>
      <FormSection title="Program și loc de muncă">
        <SelectField name="normType" label="Normă" options={labelOptions(NORM_LABELS)} state={state} required placeholder={null} value={norm} onChange={setNorm} />
        {norm === "part" ? <Field name="hoursPerDay" label="Ore pe zi" type="number" min={1} max={7} state={state} required defaultValue={v("hoursPerDay")} /> : null}
        <SelectField name="workScheduleId" label="Program de lucru" options={options.schedules} state={state} defaultValue={v("workScheduleId") ?? only(options.schedules)} />
        <SelectField name="workPointId" label="Punct de lucru" options={options.workPoints} state={state} defaultValue={v("workPointId") ?? only(options.workPoints)} />
        <SelectField name="workMode" label="Mod de lucru" options={labelOptions(WORK_MODE_LABELS)} state={state} required defaultValue={v("workMode") ?? "office"} placeholder={null} />
      </FormSection>
      <FormSection title="Organizare">
        <SelectField name="departmentId" label="Departament" options={options.departments} state={state} value={dept} onChange={setDept} />
        <SelectField name="teamId" label="Echipă" options={teams} state={state} defaultValue={v("teamId")} key={`team-${dept}`} />
        <SelectField name="costCenterId" label="Centru de cost" options={options.costCenters} state={state} defaultValue={v("costCenterId")} />
        <SelectField name="managerPersonId" label="Manager" options={options.managers} state={state} defaultValue={v("managerPersonId")} placeholder="— fără manager —" />
      </FormSection>
      <FormSection title="Salariu, concediu, preaviz">
        <Field name="baseSalary" label="Salariu de bază brut (lei)" type="number" step="0.01" min={0} state={state} required defaultValue={v("baseSalary")} sensitive />
        <Field name="mealTicketValue" label="Valoare tichet de masă (lei)" type="number" step="0.01" min={0} state={state} defaultValue={v("mealTicketValue")} />
        <Field name="annualLeaveDays" label="Zile CO pe an" type="number" min={20} state={state} defaultValue={v("annualLeaveDays") ?? "20"} hint="Minimum legal: 20 de zile lucrătoare." />
        <Field name="noticeResignationDays" label="Preaviz la demisie (zile lucrătoare)" type="number" min={0} state={state} defaultValue={v("noticeResignationDays") ?? "20"} hint="Maximum 20 (execuție) / 45 (conducere)." />
        <Field name="noticeDismissalDays" label="Preaviz la concediere (zile lucrătoare)" type="number" min={20} state={state} defaultValue={v("noticeDismissalDays") ?? "20"} />
        {mode === "new" ? (
          <Field name="probationDays" label="Perioadă de probă (zile)" type="number" min={0} state={state} defaultValue={v("probationDays")} hint={probationHint} />
        ) : null}
      </FormSection>
    </>
  );
}
