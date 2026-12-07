"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { initialFormState } from "@/lib/form";
import { PasswordRules } from "../password-rules";
import { resetPasswordAction } from "../actions";

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, initialFormState);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Setați o parolă nouă</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4">
          <FormMessage state={state} />
          {state.ok ? (
            <Link href="/login" className="text-center text-sm text-primary hover:underline">
              Mergi la autentificare
            </Link>
          ) : (
            <>
              <input type="hidden" name="token" value={token} />
              <PasswordRules />
              <Field name="password" label="Parolă nouă" type="password" autoComplete="new-password" required state={state} />
              <Field name="confirm" label="Repetați parola" type="password" autoComplete="new-password" required state={state} />
              <SubmitButton>Salvează parola</SubmitButton>
            </>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
