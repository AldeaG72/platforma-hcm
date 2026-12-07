"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { initialFormState } from "@/lib/form";
import { forgotPasswordAction } from "../actions";

export default function ForgotPasswordPage() {
  const [state, action] = useActionState(forgotPasswordAction, initialFormState);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Am uitat parola</CardTitle>
        <CardDescription>Vă trimitem pe email un link pentru a seta o parolă nouă.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4">
          <FormMessage state={state} />
          {!state.ok ? (
            <>
              <Field name="email" label="Email" type="email" autoComplete="username" required state={state} />
              <SubmitButton pendingText="Se trimite…">Trimite linkul</SubmitButton>
            </>
          ) : null}
          <Link href="/login" className="text-center text-sm text-primary hover:underline">
            Înapoi la autentificare
          </Link>
        </form>
      </CardContent>
    </Card>
  );
}
