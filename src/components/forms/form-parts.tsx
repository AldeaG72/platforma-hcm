"use client";

import { useFormStatus } from "react-dom";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FormState } from "@/lib/form";
import { cn } from "@/lib/utils";

export function SubmitButton({ children, pendingText, className, variant }: {
  children: React.ReactNode;
  pendingText?: string;
  className?: string;
  variant?: "default" | "outline" | "destructive" | "secondary";
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className={className} variant={variant}>
      {pending ? (pendingText ?? "Se salvează…") : children}
    </Button>
  );
}

export function FormMessage({ state }: { state: FormState }) {
  if (!state.message) return null;
  return <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>;
}

export function Field({
  name,
  label,
  state,
  hint,
  required,
  sensitive,
  className,
  defaultValue,
  ...inputProps
}: React.ComponentProps<"input"> & {
  name: string;
  label: string;
  state?: FormState;
  hint?: string;
  sensitive?: boolean;
}) {
  const errors = state?.fieldErrors?.[name];
  const id = `f-${name}`;
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
        {sensitive ? <span className="ml-2 text-xs font-normal text-sensitive">(dată sensibilă)</span> : null}
      </Label>
      <Input
        {...inputProps}
        id={id}
        name={name}
        required={required}
        aria-invalid={errors ? true : undefined}
        aria-describedby={errors ? `${id}-err` : hint ? `${id}-hint` : undefined}
        defaultValue={state?.values?.[name] ?? (defaultValue as string | undefined)}
        key={state?.values?.[name] ?? String(defaultValue ?? "")}
      />
      {hint && !errors ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <FieldErrors id={`${id}-err`} errors={errors} />
    </div>
  );
}

export function FieldErrors({ id, errors }: { id?: string; errors?: string[] }) {
  if (!errors?.length) return null;
  return (
    <ul id={id} className="text-xs text-destructive">
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  );
}
