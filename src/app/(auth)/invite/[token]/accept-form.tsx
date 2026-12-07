"use client";

import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { initialFormState } from "@/lib/form";
import { acceptInvitationAction } from "../../actions";
import { PasswordRules } from "../../password-rules";

export function AcceptInvitationForm({ token, name, email }: { token: string; name: string; email: string }) {
  const [state, action] = useActionState(acceptInvitationAction, initialFormState);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bun venit, {name}!</CardTitle>
        <CardDescription>
          Alegeți parola pentru contul <strong>{email}</strong>.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4">
          <FormMessage state={state} />
          <input type="hidden" name="token" value={token} />
          <input type="email" name="username" value={email} autoComplete="username" readOnly hidden />
          <PasswordRules />
          <Field name="password" label="Parolă" type="password" autoComplete="new-password" required state={state} />
          <Field name="confirm" label="Repetați parola" type="password" autoComplete="new-password" required state={state} />
          <SubmitButton pendingText="Se activează…">Activează contul</SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}
