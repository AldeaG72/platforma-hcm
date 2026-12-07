"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Field, FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { initialFormState } from "@/lib/form";
import { verifySecondFactorAction } from "../../actions";

export function SecondFactorForm() {
  const [state, action] = useActionState(verifySecondFactorAction, initialFormState);
  const [backup, setBackup] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Verificare în doi pași</CardTitle>
        <CardDescription>
          {backup
            ? "Introduceți unul dintre codurile de rezervă primite la activare. Fiecare cod se poate folosi o singură dată."
            : "Deschideți aplicația de autentificare de pe telefon și introduceți codul de 6 cifre."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid gap-4">
          <FormMessage state={state} />
          <input type="hidden" name="mode" value={backup ? "backup" : "totp"} />
          <Field
            name="code"
            label={backup ? "Cod de rezervă" : "Cod"}
            inputMode={backup ? "text" : "numeric"}
            autoComplete="one-time-code"
            autoFocus
            required
            key={backup ? "b" : "t"}
          />
          <SubmitButton pendingText="Se verifică…">Verifică</SubmitButton>
          <Button type="button" variant="link" onClick={() => setBackup(!backup)}>
            {backup ? "Folosesc codul din aplicație" : "Nu am telefonul la mine – folosesc un cod de rezervă"}
          </Button>
          <Link href="/login" className="text-center text-sm text-muted-foreground hover:underline">
            Înapoi la autentificare
          </Link>
        </form>
      </CardContent>
    </Card>
  );
}
