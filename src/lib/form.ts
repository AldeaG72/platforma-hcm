// Shared shape returned by server actions to forms.
import type { ZodError } from "zod";

export type FormState = {
  ok?: boolean;
  /** Message shown above the form (success or general error). */
  message?: string;
  /** Per-field validation errors. */
  fieldErrors?: Record<string, string[]>;
  /** Echo of submitted values so the form keeps what the user typed. */
  values?: Record<string, string>;
  /** Changes on every server answer; forms with controlled fields remount on it so they show the echoed values. */
  nonce?: number;
};

export const initialFormState: FormState = {};

export function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION") && !/password/i.test(key) && key !== "code") values[key] = value;
  }
  return values;
}

export function fromZodError(error: ZodError, formData: FormData): FormState {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_form");
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return { ok: false, message: "Verificați câmpurile marcate.", fieldErrors, values: formValues(formData) };
}
