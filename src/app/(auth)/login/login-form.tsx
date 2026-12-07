"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { initialFormState } from "@/lib/form";
import { signInAction } from "../actions";

export function LoginForm() {
  const [state, action] = useActionState(signInAction, initialFormState);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Autentificare</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4">
          <FormMessage state={state} />
          <Field name="email" label="Email" type="email" autoComplete="username" required state={state} />
          <Field name="password" label="Parolă" type="password" autoComplete="current-password" required />
          <SubmitButton pendingText="Se verifică…">Intră în cont</SubmitButton>
          <div className="flex flex-col gap-1 text-center text-sm">
            <Link href="/forgot-password" className="text-primary hover:underline">
              Am uitat parola
            </Link>
            <span className="text-xs text-muted-foreground">
              Autentificarea cu număr de telefon (cod SMS) va fi disponibilă după alegerea furnizorului SMS.
            </span>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
