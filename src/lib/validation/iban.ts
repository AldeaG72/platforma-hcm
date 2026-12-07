// IBAN validation (ISO 13616, mod 97). Romanian IBANs: RO + 2 check digits +
// 4-letter bank code + 16 alphanumeric characters = 24 characters.

export function normaliseIban(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

function mod97(numeric: string): number {
  let rest = 0;
  for (const ch of numeric) rest = (rest * 10 + Number(ch)) % 97;
  return rest;
}

export function ibanChecksumOk(iban: string): boolean {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return mod97(numeric) === 1;
}

export type IbanResult = { ok: true; iban: string; bankCode: string | null } | { ok: false; error: string };

export function parseIban(raw: string): IbanResult {
  const iban = normaliseIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return { ok: false, error: "IBAN-ul nu are un format valid." };
  if (iban.startsWith("RO") && !/^RO\d{2}[A-Z]{4}[A-Z0-9]{16}$/.test(iban)) {
    return { ok: false, error: "IBAN-ul românesc are 24 de caractere: RO, 2 cifre, codul băncii (4 litere) și 16 caractere." };
  }
  if (!ibanChecksumOk(iban)) return { ok: false, error: "IBAN-ul nu este corect (cifrele de control nu se potrivesc)." };
  return { ok: true, iban, bankCode: iban.startsWith("RO") ? iban.slice(4, 8) : null };
}

/** Builds a valid Romanian IBAN from a bank code and account part (fake data / tests only). */
export function makeRoIban(bankCode: string, account: string): string {
  const bban = (bankCode + account.padStart(16, "0")).toUpperCase();
  const numeric = (bban + "RO00").replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  const check = 98 - mod97(numeric);
  return `RO${String(check).padStart(2, "0")}${bban}`;
}

/** A few Romanian bank codes → names, used to fill in the bank automatically. */
export const RO_BANKS: Record<string, string> = {
  BTRL: "Banca Transilvania",
  RNCB: "BCR",
  BRDE: "BRD – Groupe Société Générale",
  INGB: "ING Bank",
  RZBR: "Raiffeisen Bank",
  BACX: "UniCredit Bank",
  CECE: "CEC Bank",
  TREZ: "Trezoreria Statului",
  OTPV: "OTP Bank",
  BPOS: "Banca Românească",
  PIRB: "First Bank",
  LIBR: "Libra Internet Bank",
  REVO: "Revolut",
};
