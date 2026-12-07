import { PASSWORD_MIN_LENGTH } from "@/lib/password-policy";

export function PasswordRules() {
  return (
    <p className="text-xs text-muted-foreground">
      Parola trebuie să aibă cel puțin {PASSWORD_MIN_LENGTH} caractere, cel puțin o literă și o cifră și să nu conțină adresa de email.
    </p>
  );
}
