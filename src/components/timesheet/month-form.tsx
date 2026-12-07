"use client";

import { useActionState } from "react";
import { FieldErrors, FormMessage, SubmitButton, TextareaField } from "@/components/forms/form-parts";
import { initialFormState, type FormState } from "@/lib/form";
import { cn } from "@/lib/utils";

export type FormDay = {
  day: number;
  date: string;
  label: string;
  weekend: boolean;
  employed: boolean;
  generated: string;
  effective: string;
  raw: {
    code: string | null;
    workedHours: number | null;
    startTime: string | null;
    endTime: string | null;
    nightHours: number | null;
    weekendHolidayHours: number | null;
    overtimeHours: number;
    overtimeMode: "paid" | "time_off" | null;
    planHours: number | null;
    planStart: string | null;
    planEnd: string | null;
    note: string | null;
  };
};

type Field = "code" | "hours" | "start" | "end" | "night" | "wh" | "ot" | "otm" | "plan" | "pstart" | "pend" | "note";

const CODE_OPTIONS_HR: [string, string][] = [
  ["auto", "Automat"],
  ["worked", "Lucrat"],
  ["NE", "NE – nemotivat"],
  ["CO", "CO"],
  ["CM", "CM"],
  ["CFP", "CFP"],
  ["EF", "EF"],
  ["DS", "DS"],
  ["CS", "CS"],
  ["CP", "CP"],
  ["SL", "SL"],
];
const CODE_OPTIONS_MANAGER: [string, string][] = [
  ["auto", "Automat"],
  ["NE", "NE – nemotivat"],
];

const cls = "h-8 w-full min-w-0 rounded border border-input bg-card px-1.5 text-sm aria-invalid:border-destructive";

/**
 * One contract's month, one line per day. Empty fields keep the generated value;
 * the manager sees only the fields they may enter (SPEC §6.11).
 */
export function MonthForm({
  action,
  days,
  fields,
  individual,
  locked,
  isHr,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  days: FormDay[];
  fields: Field[];
  individual: boolean;
  locked: boolean;
  isHr: boolean;
}) {
  const [state, formAction] = useActionState(action, initialFormState);
  const has = (f: Field) => fields.includes(f) && (individual || !["plan", "pstart", "pend"].includes(f));
  const v = (name: string, fallback: string) => state.values?.[name] ?? fallback;
  const err = (name: string) => state.fieldErrors?.[name];
  const input = (name: string, fallback: string, props: React.ComponentProps<"input"> = {}) => (
    <>
      <input name={name} defaultValue={v(name, fallback)} aria-invalid={err(name) ? true : undefined} className={cls} {...props} />
      <FieldErrors errors={err(name)} />
    </>
  );
  const codes = isHr ? CODE_OPTIONS_HR : CODE_OPTIONS_MANAGER;
  return (
    <form action={formAction} className="grid gap-4" key={state.nonce ?? "f"}>
      <FormMessage state={state} />
      <div className="relative w-full overflow-x-auto rounded-md border">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-muted/50 text-xs">
            <tr>
              <th scope="col" className="sticky left-0 z-10 min-w-24 bg-muted p-2 text-left font-medium">
                Ziua
              </th>
              <th scope="col" className="min-w-28 p-2 text-left font-medium">
                Din program / concedii
              </th>
              {has("plan") ? (
                <th scope="col" className="min-w-48 p-2 text-left font-medium">
                  Program individual (ore, început, sfârșit)
                </th>
              ) : null}
              {has("code") ? (
                <th scope="col" className="min-w-32 p-2 text-left font-medium">
                  Cod
                </th>
              ) : null}
              {has("hours") ? (
                <th scope="col" className="min-w-16 p-2 text-left font-medium">
                  Ore lucrate
                </th>
              ) : null}
              {has("start") ? (
                <th scope="col" className="min-w-40 p-2 text-left font-medium">
                  Intrare – ieșire
                </th>
              ) : null}
              {has("ot") ? (
                <th scope="col" className="min-w-40 p-2 text-left font-medium">
                  Ore suplimentare
                </th>
              ) : null}
              {has("night") ? (
                <th scope="col" className="min-w-16 p-2 text-left font-medium">
                  Ore noapte
                </th>
              ) : null}
              {has("wh") ? (
                <th scope="col" className="min-w-16 p-2 text-left font-medium">
                  Ore W/SL
                </th>
              ) : null}
              {has("note") ? (
                <th scope="col" className="min-w-40 p-2 text-left font-medium">
                  Observație
                </th>
              ) : null}
              <th scope="col" className="min-w-20 p-2 text-left font-medium">
                Rezultat
              </th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => {
              const r = d.raw;
              const n = d.day;
              const codeNow = r.code === null ? "auto" : r.code === "" ? "worked" : r.code;
              return (
                <tr key={d.date} className={cn("border-t align-top", d.weekend && "bg-muted/40", !d.employed && "opacity-50")}>
                  <th scope="row" className={cn("sticky left-0 z-10 p-2 text-left font-normal", d.weekend ? "bg-muted" : "bg-background")}>
                    <span className="font-medium tabular-nums">{String(n).padStart(2, "0")}</span> <span className="text-xs text-muted-foreground">{d.label}</span>
                  </th>
                  <td className="p-2 text-xs text-muted-foreground">{d.employed ? d.generated : "în afara contractului"}</td>
                  {d.employed ? (
                    <>
                      {has("plan") ? (
                        <td className="p-1">
                          <div className="grid grid-cols-[3.5rem_1fr_1fr] gap-1">
                            <div>{input(`plan_${n}`, r.planHours?.toString() ?? "", { inputMode: "decimal", "aria-label": `Ore planificate ziua ${n}` })}</div>
                            <div>{input(`pstart_${n}`, r.planStart ?? "", { type: "time", "aria-label": `Început ziua ${n}` })}</div>
                            <div>{input(`pend_${n}`, r.planEnd ?? "", { type: "time", "aria-label": `Sfârșit ziua ${n}` })}</div>
                          </div>
                        </td>
                      ) : null}
                      {has("code") ? (
                        <td className="p-1">
                          <select name={`code_${n}`} defaultValue={v(`code_${n}`, codes.some(([k]) => k === codeNow) ? codeNow : "auto")} className={cls} aria-label={`Cod ziua ${n}`} aria-invalid={err(`code_${n}`) ? true : undefined}>
                            {codes.map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                            {!codes.some(([k]) => k === codeNow) ? <option value={codeNow}>{codeNow}</option> : null}
                          </select>
                          <FieldErrors errors={err(`code_${n}`)} />
                        </td>
                      ) : null}
                      {has("hours") ? <td className="p-1">{input(`hours_${n}`, r.workedHours?.toString() ?? "", { inputMode: "decimal", "aria-label": `Ore lucrate ziua ${n}` })}</td> : null}
                      {has("start") ? (
                        <td className="p-1">
                          <div className="grid grid-cols-2 gap-1">
                            <div>{input(`start_${n}`, r.startTime ?? "", { type: "time", "aria-label": `Ora de intrare ziua ${n}` })}</div>
                            <div>{input(`end_${n}`, r.endTime ?? "", { type: "time", "aria-label": `Ora de ieșire ziua ${n}` })}</div>
                          </div>
                        </td>
                      ) : null}
                      {has("ot") ? (
                        <td className="p-1">
                          <div className="grid grid-cols-[3.5rem_1fr] gap-1">
                            <div>{input(`ot_${n}`, r.overtimeHours ? String(r.overtimeHours) : "", { inputMode: "decimal", "aria-label": `Ore suplimentare ziua ${n}` })}</div>
                            <select name={`otm_${n}`} defaultValue={v(`otm_${n}`, r.overtimeMode ?? "paid")} className={cls} aria-label={`Ore suplimentare ziua ${n}: plătite sau compensate`}>
                              <option value="paid">plătite</option>
                              <option value="time_off">timp liber</option>
                            </select>
                          </div>
                        </td>
                      ) : null}
                      {has("night") ? <td className="p-1">{input(`night_${n}`, r.nightHours?.toString() ?? "", { inputMode: "decimal", "aria-label": `Ore de noapte ziua ${n}` })}</td> : null}
                      {has("wh") ? <td className="p-1">{input(`wh_${n}`, r.weekendHolidayHours?.toString() ?? "", { inputMode: "decimal", "aria-label": `Ore weekend sau sărbătoare ziua ${n}` })}</td> : null}
                      {has("note") ? <td className="p-1">{input(`note_${n}`, r.note ?? "", { "aria-label": `Observație ziua ${n}`, maxLength: 300 })}</td> : null}
                    </>
                  ) : (
                    <td colSpan={fields.length} />
                  )}
                  <td className="p-2 font-medium tabular-nums">{d.effective}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Câmpurile goale păstrează valoarea calculată din program, concedii și sărbători. „Automat” la cod = codul calculat; „Lucrat” anulează un cod calculat.</p>
      {locked ? <TextareaField name="reason" label="Motivul corecturii (pontajul este validat)" state={state} required /> : null}
      <div>
        <SubmitButton pendingText="Se salvează…">Salvează pontajul</SubmitButton>
      </div>
    </form>
  );
}
