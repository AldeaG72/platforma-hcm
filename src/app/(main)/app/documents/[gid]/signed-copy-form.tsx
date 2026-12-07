"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialFormState } from "@/lib/form";
import { uploadSignedCopyAction } from "../actions";

export function SignedCopyForm({ generatedId }: { generatedId: string }) {
  const [state, action] = useActionState(uploadSignedCopyAction.bind(null, generatedId), initialFormState);
  return (
    <form action={action} className="grid gap-3">
      <FormMessage state={state} />
      <div className="grid gap-1.5">
        <Label htmlFor="signed-file">Scan (PDF, JPG sau PNG)</Label>
        <Input id="signed-file" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" required />
      </div>
      <SubmitButton pendingText="Se încarcă…">Încarcă copia semnată</SubmitButton>
    </form>
  );
}
