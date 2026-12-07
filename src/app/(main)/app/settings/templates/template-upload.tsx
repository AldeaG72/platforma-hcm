"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/forms/form-parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { uploadTemplateAction, type TemplateUploadState } from "../actions";

export function TemplateUpload({ code }: { code: string }) {
  const [state, action] = useActionState(uploadTemplateAction.bind(null, code), {} as TemplateUploadState);
  return (
    <details>
      <summary className="cursor-pointer text-primary">Încarcă o versiune proprie</summary>
      <form action={action} className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" key={state.ok ? state.nonce : "f"}>
        <div className="grid gap-1.5">
          <Label htmlFor={`file-${code}`}>Fișier Word (.docx)</Label>
          <Input id={`file-${code}`} name="file" type="file" accept=".docx" required />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`note-${code}`}>Notă</Label>
          <Input id={`note-${code}`} name="note" placeholder="ce s-a schimbat" />
        </div>
        <SubmitButton pendingText="Se verifică…">Încarcă</SubmitButton>
      </form>
      {state.message ? (
        <p role="status" className={state.ok ? "mt-2 text-sm text-emerald-700" : "mt-2 text-sm text-destructive"}>
          {state.message}
        </p>
      ) : null}
      {state.warnings?.map((w) => (
        <p key={w} className="mt-1 text-sm text-amber-700">
          {w}
        </p>
      ))}
    </details>
  );
}
