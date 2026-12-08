"use client";

import { useFormStatus } from "react-dom";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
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
    <div className={cn("grid content-start gap-1.5", className)}>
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
        {...(inputProps.value !== undefined ? {} : { defaultValue: state?.values?.[name] ?? (defaultValue as string | undefined) })}
        key={inputProps.value !== undefined ? "controlled" : (state?.values?.[name] ?? String(defaultValue ?? ""))}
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

export type Option = { value: string; label: string };

export function SelectField({
  name,
  label,
  state,
  options,
  defaultValue,
  required,
  sensitive,
  placeholder = "— alegeți —",
  hint,
  className,
  onChange,
  value,
}: {
  name: string;
  label: string;
  state?: FormState;
  options: Option[];
  defaultValue?: string | null;
  required?: boolean;
  sensitive?: boolean;
  placeholder?: string | null;
  hint?: string;
  className?: string;
  onChange?: (value: string) => void;
  value?: string;
}) {
  const errors = state?.fieldErrors?.[name];
  const id = `f-${name}`;
  const initial = state?.values?.[name] ?? defaultValue ?? "";
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
        {sensitive ? <span className="ml-2 text-xs font-normal text-sensitive">(dată sensibilă)</span> : null}
      </Label>
      <NativeSelect
        id={id}
        name={name}
        required={required}
        aria-invalid={errors ? true : undefined}
        key={value !== undefined ? "controlled" : initial}
        {...(value !== undefined ? { value } : { defaultValue: initial })}
        onChange={(e) => onChange?.(e.target.value)}
      >
        {placeholder !== null ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
      {hint && !errors ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <FieldErrors errors={errors} />
    </div>
  );
}

export function TextareaField({ name, label, state, defaultValue, required, className, rows = 2 }: {
  name: string;
  label: string;
  state?: FormState;
  defaultValue?: string | null;
  required?: boolean;
  className?: string;
  rows?: number;
}) {
  const errors = state?.fieldErrors?.[name];
  const id = `f-${name}`;
  const initial = state?.values?.[name] ?? defaultValue ?? "";
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      <Textarea id={id} name={name} rows={rows} required={required} defaultValue={initial} key={initial} aria-invalid={errors ? true : undefined} />
      <FieldErrors errors={errors} />
    </div>
  );
}

export const toOptions = (values: readonly string[]): Option[] => values.map((v) => ({ value: v, label: v }));
export const labelOptions = (labels: Record<string, string>): Option[] => Object.entries(labels).map(([value, label]) => ({ value, label }));

/** Section of a long form. */
export function FormSection({ title, children, description }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {description ? <p className="-mt-2 text-xs text-muted-foreground">{description}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </fieldset>
  );
}
