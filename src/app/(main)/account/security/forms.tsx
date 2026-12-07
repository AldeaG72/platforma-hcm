"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { initialFormState } from "@/lib/form";
import { PasswordRules } from "@/app/(auth)/password-rules";
import {
  changePasswordAction,
  confirmTwoFactorAction,
  disableTwoFactorAction,
  startTwoFactorAction,
  type TwoFactorSetupState,
} from "./actions";

export function ChangePasswordForm() {
  const [state, action] = useActionState(changePasswordAction, initialFormState);
  return (
    <form action={action} className="grid gap-4">
      <FormMessage state={state} />
      <Field name="currentPassword" label="Parola actuală" type="password" autoComplete="current-password" required state={state} />
      <PasswordRules />
      <Field name="password" label="Parola nouă" type="password" autoComplete="new-password" required state={state} />
      <Field name="confirm" label="Repetați parola nouă" type="password" autoComplete="new-password" required state={state} />
      <div>
        <SubmitButton>Schimbă parola</SubmitButton>
      </div>
    </form>
  );
}

const initialSetup: TwoFactorSetupState = { step: "password" };

export function TwoFactorSetup() {
  const [started, start] = useActionState(startTwoFactorAction, initialSetup);
  const [confirmed, confirm] = useActionState(confirmTwoFactorAction, initialSetup);

  if (started.step !== "scan") {
    return (
      <form action={start} className="grid gap-4">
        <FormMessage state={started} />
        <p className="text-sm">Pasul 1 din 2 – confirmați parola.</p>
        <Field name="password" label="Parola contului" type="password" autoComplete="current-password" required state={started} />
        <div>
          <SubmitButton pendingText="Se pregătește…">Continuă</SubmitButton>
        </div>
      </form>
    );
  }

  return (
    <div className="grid gap-5">
      <p className="text-sm">Pasul 2 din 2 – scanați codul QR cu aplicația de autentificare, apoi introduceți codul afișat.</p>
      <div className="flex flex-col items-start gap-4 sm:flex-row">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={started.qrDataUrl} alt="Cod QR pentru aplicația de autentificare" width={220} height={220} className="rounded border" />
        <div className="text-sm">
          <p className="text-muted-foreground">Nu puteți scana? Introduceți manual cheia:</p>
          <code className="mt-1 block break-all rounded bg-muted px-2 py-1 font-mono text-xs" data-testid="totp-secret">
            {started.secret}
          </code>
        </div>
      </div>
      <div className="rounded-md border p-3">
        <p className="mb-2 text-sm font-medium">Coduri de rezervă</p>
        <p className="mb-2 text-xs text-muted-foreground">
          Notați-le și păstrați-le în siguranță. Fiecare cod vă permite o singură autentificare dacă nu aveți telefonul la
          dumneavoastră. Nu vor mai fi afișate.
        </p>
        <ul className="grid grid-cols-2 gap-1 font-mono text-sm sm:grid-cols-5">
          {started.backupCodes?.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
      <form action={confirm} className="grid gap-4">
        <FormMessage state={confirmed} />
        <Field name="code" label="Codul din aplicație" inputMode="numeric" autoComplete="one-time-code" required state={confirmed} />
        <div>
          <SubmitButton pendingText="Se verifică…">Activează</SubmitButton>
        </div>
      </form>
    </div>
  );
}

export function DisableTwoFactorForm() {
  const [state, action] = useActionState(disableTwoFactorAction, initialFormState);
  return (
    <form action={action} className="grid gap-4">
      <FormMessage state={state} />
      <Field name="password" label="Parola contului" type="password" autoComplete="current-password" required state={state} />
      <div>
        <SubmitButton variant="outline">Dezactivează</SubmitButton>
      </div>
    </form>
  );
}
