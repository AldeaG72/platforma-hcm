// Password policy (SPEC §6.19 "politică de parole rezonabilă").
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Returns a list of problems in Romanian; empty = password accepted. */
export function checkPassword(password: string, email?: string | null): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`Parola trebuie să aibă cel puțin ${PASSWORD_MIN_LENGTH} caractere.`);
  if (password.length > PASSWORD_MAX_LENGTH) problems.push(`Parola poate avea cel mult ${PASSWORD_MAX_LENGTH} caractere.`);
  if (!/\p{L}/u.test(password)) problems.push("Parola trebuie să conțină cel puțin o literă.");
  if (!/\d/.test(password)) problems.push("Parola trebuie să conțină cel puțin o cifră.");
  const local = email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && password.toLowerCase().includes(local)) {
    problems.push("Parola nu poate conține adresa de email.");
  }
  if (/^(.)\1+$/.test(password)) problems.push("Parola nu poate fi un singur caracter repetat.");
  return problems;
}
