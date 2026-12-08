"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { ALERT_KIND_LABELS, THRESHOLD_LABELS, type AlertKind, type AlertSettings, type ThresholdKey } from "@/lib/alerts";
import { initialFormState } from "@/lib/form";
import { alertSettingsAction } from "./actions";

const OTHER_KINDS: AlertKind[] = ["awaiting_signature", "sick_original", "ack_pending", "negative_leave"];

function KindToggle({ kind, checked }: { kind: AlertKind; checked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={`on_${kind}`} defaultChecked={checked} className="size-4" /> Afișează: {ALERT_KIND_LABELS[kind]}
    </label>
  );
}

export function AlertSettingsForm({ settings }: { settings: AlertSettings }) {
  const [state, action] = useActionState(alertSettingsAction, initialFormState);
  return (
    <form action={action} className="grid gap-4" key={state.ok ? state.nonce : "f"}>
      <FormMessage state={state} />
      {(Object.keys(THRESHOLD_LABELS) as ThresholdKey[]).map((k) => (
        <fieldset key={k} className="grid gap-3 rounded-lg border p-4">
          <legend className="px-1 text-sm font-semibold">{THRESHOLD_LABELS[k].title}</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {THRESHOLD_LABELS[k].covers.map((kind) => (
              <KindToggle key={kind} kind={kind} checked={settings.enabled[kind]} />
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 sm:max-w-lg">
            <Field name={`notice_${k}`} label="Apare cu câte zile înainte" type="number" min={1} max={365} required defaultValue={String(settings.days[k].notice)} state={state} />
            <Field name={`urgent_${k}`} label="Devine urgentă cu câte zile înainte" type="number" min={0} max={365} required defaultValue={String(settings.days[k].urgent)} state={state} />
          </div>
        </fieldset>
      ))}
      <fieldset className="grid gap-3 rounded-lg border p-4">
        <legend className="px-1 text-sm font-semibold">Alte alerte</legend>
        <div className="grid gap-2">
          {OTHER_KINDS.map((kind) => (
            <KindToggle key={kind} kind={kind} checked={settings.enabled[kind]} />
          ))}
        </div>
        <Field
          name="signatureUrgentAfter"
          label="Copia semnată devine urgentă după câte zile"
          type="number"
          min={1}
          max={365}
          required
          defaultValue={String(settings.signatureUrgentAfter)}
          state={state}
          className="sm:max-w-xs"
          hint="Numărate de la generarea documentului."
        />
      </fieldset>
      <div>
        <SubmitButton>Salvează pragurile</SubmitButton>
      </div>
    </form>
  );
}
