"use client";

import { useActionState, useMemo, useState } from "react";
import { Field, FormMessage, labelOptions, SelectField, SubmitButton, TextareaField } from "@/components/forms/form-parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatRo } from "@/lib/dates";
import {
  lastWorkedDay,
  leaveEarned,
  proposedResignationDate,
  TERMINATION_BASES,
  TERMINATION_CATEGORY_LABELS,
} from "@/lib/employment-events";
import { initialFormState } from "@/lib/form";
import { terminateContractAction } from "../../../../actions";

type Props = {
  personId: string;
  contractId: string;
  today: string;
  holidays: string[];
  contract: { startDate: string; annualLeaveDays: number; noticeResignationDays: number; probationEndDate: string | null };
  /** Approved leave of the current year, from the leave module. */
  leave: { year: number; carryover: number; taken: number; planned: number; unpaid: number; sick: number };
};

const isoOk = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export function TerminateForm({ personId, contractId, today, holidays, contract, leave }: Props) {
  const [state, action] = useActionState(terminateContractAction.bind(null, personId, contractId), initialFormState);
  const v = state.values ?? {};
  const isHoliday = useMemo(() => {
    const set = new Set(holidays);
    return (d: string) => set.has(d);
  }, [holidays]);
  const [basisCode, setBasisCode] = useState(v.basisCode ?? "");
  const [requestDate, setRequestDate] = useState(v.requestDate ?? "");
  const [terminationDate, setTerminationDate] = useState(v.terminationDate ?? "");
  const [leaveDue, setLeaveDue] = useState(v.leaveDue ?? "");
  const [leaveTaken, setLeaveTaken] = useState(v.leaveTaken ?? String(leave.taken + leave.planned));
  const [leaveToCompensate, setLeaveToCompensate] = useState(v.leaveToCompensate ?? "");
  const basis = TERMINATION_BASES.find((b) => b.code === basisCode);

  const recompute = (date: string, taken: string) => {
    if (!isoOk(date)) return;
    // Earned this year (pro rata) plus the days carried over from last year.
    const due = leaveEarned(contract.annualLeaveDays, contract.startDate, lastWorkedDay(date)) + leave.carryover;
    setLeaveDue(String(due));
    setLeaveToCompensate(String(Math.max(0, due - (Number(taken) || 0))));
  };
  const propose = (code: string, request: string) => {
    const b = TERMINATION_BASES.find((x) => x.code === code);
    if (b?.usesNotice && isoOk(request)) {
      const date = proposedResignationDate(request, contract.noticeResignationDays, isHoliday);
      setTerminationDate(date);
      recompute(date, leaveTaken);
    }
  };

  const probationOver = contract.probationEndDate ? contract.probationEndDate < today : true;
  return (
    <form action={action} className="grid gap-5" noValidate>
      <FormMessage state={state} />
      <SelectField
        name="basisCode"
        label="Temeiul legal"
        options={TERMINATION_BASES.map((b) => ({ value: b.code, label: b.label }))}
        state={state}
        required
        value={basisCode}
        onChange={(code) => {
          setBasisCode(code);
          propose(code, requestDate);
        }}
      />
      {basis && basis.code !== "other" ? (
        <p className="text-sm text-muted-foreground">
          {basis.legal} · categoria: {TERMINATION_CATEGORY_LABELS[basis.category]}
        </p>
      ) : null}
      {basis?.probation && probationOver ? <p className="text-sm text-warning-text">Atenție: perioada de probă a acestui contract s-a încheiat.</p> : null}
      {basis?.code === "other" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextareaField name="legalBasis" label="Temeiul legal (textul din decizie)" state={state} required className="sm:col-span-2" />
          <SelectField name="category" label="Categoria (raport de fluctuație)" options={labelOptions(TERMINATION_CATEGORY_LABELS)} state={state} required />
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Field name="requestNo" label="Nr. cererii / notificării" state={state} />
        <div className="grid gap-1.5">
          <Label htmlFor="f-requestDate">
            Data cererii{basis?.usesNotice ? <span className="text-destructive"> *</span> : null}
          </Label>
          <Input
            id="f-requestDate"
            name="requestDate"
            type="date"
            value={requestDate}
            onChange={(e) => {
              setRequestDate(e.target.value);
              propose(basisCode, e.target.value);
            }}
            aria-invalid={state.fieldErrors?.requestDate ? true : undefined}
          />
          {state.fieldErrors?.requestDate ? <p className="text-xs text-destructive">{state.fieldErrors.requestDate[0]}</p> : null}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="f-terminationDate">
            Data încetării (prima zi nelucrată)<span className="text-destructive"> *</span>
          </Label>
          <Input
            id="f-terminationDate"
            name="terminationDate"
            type="date"
            value={terminationDate}
            onChange={(e) => {
              setTerminationDate(e.target.value);
              recompute(e.target.value, leaveTaken);
            }}
            aria-invalid={state.fieldErrors?.terminationDate ? true : undefined}
          />
          {state.fieldErrors?.terminationDate ? <p className="text-xs text-destructive">{state.fieldErrors.terminationDate[0]}</p> : null}
        </div>
      </div>
      {isoOk(terminationDate) ? (
        <p className="text-sm" role="status">
          Ultima zi lucrată: <strong>{formatRo(lastWorkedDay(terminationDate))}</strong>
          {basis?.usesNotice ? ` · preaviz de ${contract.noticeResignationDays} zile lucrătoare din contract` : ""}
        </p>
      ) : null}

      <fieldset className="grid gap-4 rounded-md border p-4">
        <legend className="px-1 text-sm font-medium">Concediu de odihnă și lichidare</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="f-leaveDue">CO cuvenit în anul încetării</Label>
            <Input id="f-leaveDue" name="leaveDue" type="number" min={0} value={leaveDue} onChange={(e) => setLeaveDue(e.target.value)} />
            <p className="text-xs text-muted-foreground">Calculat proporțional cu zilele lucrate în an{leave.carryover ? `, plus ${leave.carryover} zile reportate` : ""}.</p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="f-leaveTaken">CO efectuat</Label>
            <Input
              id="f-leaveTaken"
              name="leaveTaken"
              type="number"
              min={0}
              value={leaveTaken}
              onChange={(e) => {
                setLeaveTaken(e.target.value);
                setLeaveToCompensate(String(Math.max(0, (Number(leaveDue) || 0) - (Number(e.target.value) || 0))));
              }}
            />
            <p className="text-xs text-muted-foreground">
              Din concediile aprobate în {leave.year}: {leave.taken} efectuate{leave.planned ? `, ${leave.planned} planificate (anulați-le pe cele de după data încetării)` : ""}.
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="f-leaveToCompensate">Zile CO de compensat</Label>
            <Input id="f-leaveToCompensate" name="leaveToCompensate" type="number" min={0} value={leaveToCompensate} onChange={(e) => setLeaveToCompensate(e.target.value)} />
            {Number(leaveTaken) > Number(leaveDue) ? (
              <p className="text-xs text-warning-text">Sold negativ: {Number(leaveDue) - Number(leaveTaken)} zile.</p>
            ) : null}
          </div>
          <Field name="unpaidLeaveDays" label="Zile concediu fără plată (anul curent)" type="number" min={0} state={state} defaultValue={String(leave.unpaid)} />
          <Field name="unexcusedAbsenceDays" label="Zile absențe nemotivate" type="number" min={0} state={state} defaultValue="0" />
          <Field name="sickLeaveDays" label="Zile concediu medical" type="number" min={0} state={state} defaultValue={String(leave.sick)} />
        </div>
      </fieldset>
      <TextareaField name="note" label="Observații" state={state} />
      <div>
        <SubmitButton pendingText="Se salvează…">Salvează încetarea</SubmitButton>
      </div>
    </form>
  );
}
