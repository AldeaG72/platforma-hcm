// Payroll month rules (SPEC §6.13–6.15, §12.3). Pure functions – no database –
// so they can be unit-tested: the statement template columns and its checks,
// matching payslip files to contracts, request transitions and bank files.
import { parseIban } from "./validation/iban";

// ---------- statuses ----------

export const PAYROLL_STATUSES = ["timesheet_validated", "downloaded", "statement_uploaded", "approved", "returned"] as const;
export type PayrollStatus = (typeof PAYROLL_STATUSES)[number];

export const PAYROLL_STATUS_LABELS: Record<PayrollStatus, string> = {
  timesheet_validated: "Pontaj validat de HR",
  downloaded: "Descărcat de payroll",
  statement_uploaded: "Stat încărcat",
  approved: "Aprobat de HR",
  returned: "Returnat furnizorului",
};

/** The statement may be (re)uploaded until HR approves it. */
export const canUploadStatement = (s: PayrollStatus) => s !== "approved";
export const canDecideStatement = (s: PayrollStatus) => s === "statement_uploaded";

// ---------- statement template (SPEC §12.3) ----------

export type StatementKey =
  | "workingDays"
  | "workedDays"
  | "workedHours"
  | "annualLeaveDays"
  | "sickDaysEmployer"
  | "sickDaysFnuass"
  | "baseSalary"
  | "allowances"
  | "overtimePay"
  | "bonuses"
  | "annualLeavePay"
  | "sickPay"
  | "gross"
  | "cas"
  | "cass"
  | "personalDeduction"
  | "incomeTax"
  | "mealTicketCount"
  | "mealTicketValue"
  | "deductions"
  | "net"
  | "payable"
  | "cam"
  | "totalCost";

export const STATEMENT_ID_COLUMNS = ["CNP", "Marcă", "Nume", "Luna", "Anul"] as const;

export const STATEMENT_COLUMNS: { key: StatementKey; header: string; group: string }[] = [
  { key: "workingDays", header: "Zile lucrătoare", group: "Timp" },
  { key: "workedDays", header: "Zile lucrate", group: "Timp" },
  { key: "workedHours", header: "Ore lucrate", group: "Timp" },
  { key: "annualLeaveDays", header: "Zile CO", group: "Timp" },
  { key: "sickDaysEmployer", header: "Zile CM angajator", group: "Timp" },
  { key: "sickDaysFnuass", header: "Zile CM FNUASS", group: "Timp" },
  { key: "baseSalary", header: "Salariu de bază", group: "Venituri" },
  { key: "allowances", header: "Sporuri", group: "Venituri" },
  { key: "overtimePay", header: "Ore suplimentare", group: "Venituri" },
  { key: "bonuses", header: "Prime și bonusuri", group: "Venituri" },
  { key: "annualLeavePay", header: "Indemnizație CO", group: "Venituri" },
  { key: "sickPay", header: "Indemnizație CM", group: "Venituri" },
  { key: "gross", header: "Venit brut", group: "Venituri" },
  { key: "cas", header: "CAS", group: "Contribuții și impozit" },
  { key: "cass", header: "CASS", group: "Contribuții și impozit" },
  { key: "personalDeduction", header: "Deducere personală", group: "Contribuții și impozit" },
  { key: "incomeTax", header: "Impozit", group: "Contribuții și impozit" },
  { key: "mealTicketCount", header: "Număr tichete", group: "Tichete și rețineri" },
  { key: "mealTicketValue", header: "Valoare tichete", group: "Tichete și rețineri" },
  { key: "deductions", header: "Rețineri", group: "Tichete și rețineri" },
  { key: "net", header: "Salariu net", group: "Rezultat" },
  { key: "payable", header: "Rest de plată", group: "Rezultat" },
  { key: "cam", header: "CAM", group: "Cost angajator" },
  { key: "totalCost", header: "Cost total", group: "Cost angajator" },
];

export const STATEMENT_HEADERS = [...STATEMENT_ID_COLUMNS, ...STATEMENT_COLUMNS.map((c) => c.header)];

/** The template's example row: realistic fictitious amounts. */
export const STATEMENT_EXAMPLE: Record<StatementKey, number> = {
  workingDays: 21,
  workedDays: 21,
  workedHours: 168,
  annualLeaveDays: 0,
  sickDaysEmployer: 0,
  sickDaysFnuass: 0,
  baseSalary: 5000,
  allowances: 0,
  overtimePay: 0,
  bonuses: 0,
  annualLeavePay: 0,
  sickPay: 0,
  gross: 5000,
  cas: 1250,
  cass: 500,
  personalDeduction: 0,
  incomeTax: 325,
  mealTicketCount: 21,
  mealTicketValue: 840,
  deductions: 0,
  net: 2925,
  payable: 2925,
  cam: 113,
  totalCost: 5113,
};

/** A number from a spreadsheet cell: numbers, "1.234,56", "1234.56", "" → null. */
export function parseAmount(raw: unknown): number | null | "invalid" {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : "invalid";
  if (typeof raw === "object" && raw && "result" in raw) return parseAmount((raw as { result: unknown }).result);
  let s = String(raw).trim().replace(/\s|lei/gi, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : "invalid";
}

export type StatementRow = { row: number; cnp: string; employeeNo: string; name: string; month: string; values: Partial<Record<StatementKey, number | null>> };

export type ContractInMonth = {
  id: string;
  employeeNo: string;
  cnp: string | null;
  name: string;
  /** Base salary in the profile on the last day of the month (or of the contract). */
  baseSalary: number;
};

export type StatementIssue = { row?: number; employeeNo?: string; name?: string; kind: string; message: string };

export type StatementCheck = {
  /** Blocking: the file is refused. */
  errors: StatementIssue[];
  /** Shown to HR before approval. */
  differences: StatementIssue[];
  lines: (StatementRow & { contractId: string })[];
};

const fmt = (n: number) => n.toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TOLERANCE = 1; // lei: rounding of each component

/**
 * Checks an uploaded statement (SPEC §6.14):
 * - every employee number exists and is in force in the month, CNP matches, no duplicates (blocking);
 * - no employee in force is missing (difference);
 * - sums hold: gross − CAS − CASS − tax = net; net − deductions = payable; gross + CAM = total cost (differences, de confirmat);
 * - base salary = the last salary in the profile (difference).
 */
export function checkStatement(rows: StatementRow[], contracts: ContractInMonth[], month: string): StatementCheck {
  const errors: StatementIssue[] = [];
  const differences: StatementIssue[] = [];
  const lines: StatementCheck["lines"] = [];
  const byNo = new Map(contracts.map((c) => [c.employeeNo.trim(), c]));
  const byNumericNo = new Map(contracts.filter((c) => /^\d+$/.test(c.employeeNo.trim())).map((c) => [String(Number(c.employeeNo)), c]));
  const byCnp = new Map<string, ContractInMonth[]>();
  for (const c of contracts) if (c.cnp) byCnp.set(c.cnp, [...(byCnp.get(c.cnp) ?? []), c]);
  const seen = new Set<string>();

  for (const r of rows) {
    if (r.month && r.month !== month) {
      errors.push({ row: r.row, employeeNo: r.employeeNo, name: r.name, kind: "month", message: `Rândul este pentru luna ${r.month}, nu pentru ${month}.` });
      continue;
    }
    const no = r.employeeNo.trim();
    let c = no ? byNo.get(no) ?? (/^\d+$/.test(no) ? byNumericNo.get(String(Number(no))) : undefined) : undefined;
    if (!c && !no && r.cnp) {
      const list = byCnp.get(r.cnp) ?? [];
      if (list.length === 1) c = list[0];
      else if (list.length > 1) {
        errors.push({ row: r.row, name: r.name, kind: "identity", message: "Persoana are mai multe contracte: completați marca." });
        continue;
      }
    }
    if (!c) {
      errors.push({ row: r.row, employeeNo: no, name: r.name, kind: "identity", message: no ? `Marca ${no} nu are contract în vigoare în această lună.` : "Completați marca sau CNP-ul." });
      continue;
    }
    if (r.cnp && c.cnp && r.cnp !== c.cnp) {
      errors.push({ row: r.row, employeeNo: c.employeeNo, name: r.name, kind: "identity", message: `CNP-ul nu corespunde mărcii ${c.employeeNo}.` });
      continue;
    }
    if (seen.has(c.id)) {
      errors.push({ row: r.row, employeeNo: c.employeeNo, name: r.name, kind: "duplicate", message: `Marca ${c.employeeNo} apare de mai multe ori.` });
      continue;
    }
    seen.add(c.id);
    lines.push({ ...r, employeeNo: c.employeeNo, contractId: c.id });

    const v = (k: StatementKey) => r.values[k] ?? 0;
    const who = { row: r.row, employeeNo: c.employeeNo, name: c.name };
    const net = v("gross") - v("cas") - v("cass") - v("incomeTax");
    if (Math.abs(net - v("net")) > TOLERANCE) differences.push({ ...who, kind: "sum", message: `Brut − CAS − CASS − impozit = ${fmt(net)}, dar salariul net este ${fmt(v("net"))}.` });
    const payable = v("net") - v("deductions");
    if (Math.abs(payable - v("payable")) > TOLERANCE) differences.push({ ...who, kind: "sum", message: `Net − rețineri = ${fmt(payable)}, dar restul de plată este ${fmt(v("payable"))}.` });
    if (r.values.totalCost != null || r.values.cam != null) {
      const cost = v("gross") + v("cam");
      if (Math.abs(cost - v("totalCost")) > TOLERANCE) differences.push({ ...who, kind: "sum", message: `Brut + CAM = ${fmt(cost)}, dar costul total este ${fmt(v("totalCost"))}.` });
    }
    if (r.values.baseSalary == null) differences.push({ ...who, kind: "salary", message: "Salariul de bază lipsește din stat." });
    else if (Math.abs(v("baseSalary") - c.baseSalary) > 0.005) differences.push({ ...who, kind: "salary", message: `Salariul de bază din stat (${fmt(v("baseSalary"))}) diferă de cel din profil (${fmt(c.baseSalary)}).` });
  }
  if (!errors.length) {
    for (const c of contracts) if (!seen.has(c.id)) differences.push({ employeeNo: c.employeeNo, name: c.name, kind: "missing", message: "Angajatul are contract în vigoare în lună, dar lipsește din stat." });
  }
  return { errors, differences, lines };
}

export const STATEMENT_ISSUE_LABELS: Record<string, string> = {
  identity: "Identificare",
  duplicate: "Dublură",
  month: "Luna",
  sum: "Sume",
  salary: "Salariu de bază",
  missing: "Lipsește din stat",
};

// ---------- matching files to contracts ----------

/**
 * The employee number in a file name (SPEC §6.14): "0531.pdf", "0531_Popescu.pdf",
 * "0531 - fluturas.pdf" → "0531". A leading 13-digit CNP is returned as cnp.
 */
export function fileKey(fileName: string): { employeeNo: string | null; cnp: string | null } {
  const base = fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "").trim();
  const m = /^([A-Za-z0-9]+)/.exec(base);
  if (!m) return { employeeNo: null, cnp: null };
  return /^\d{13}$/.test(m[1]) ? { employeeNo: null, cnp: m[1] } : { employeeNo: m[1], cnp: null };
}

/** The contract a file belongs to, or null (stays unpublished and listed). */
export function matchFile(fileName: string, contracts: { id: string; employeeNo: string; cnp: string | null }[]): string | null {
  const { employeeNo, cnp } = fileKey(fileName);
  if (employeeNo) {
    const exact = contracts.filter((c) => c.employeeNo.trim().toLowerCase() === employeeNo.toLowerCase());
    if (exact.length === 1) return exact[0].id;
    if (!exact.length && /^\d+$/.test(employeeNo)) {
      const numeric = contracts.filter((c) => /^\d+$/.test(c.employeeNo.trim()) && Number(c.employeeNo) === Number(employeeNo));
      if (numeric.length === 1) return numeric[0].id;
    }
    return null;
  }
  if (cnp) {
    const list = contracts.filter((c) => c.cnp === cnp);
    return list.length === 1 ? list[0].id : null;
  }
  return null;
}

// ---------- document requests (SPEC §6.13) ----------

export const REQUEST_STATUSES = ["new", "at_provider", "to_check", "to_sign", "done", "rejected", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export type RequestRoute = "hr_only" | "outsourcing";

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  new: "Nouă",
  at_provider: "La outsourcing",
  to_check: "De verificat",
  to_sign: "De înregistrat și semnat",
  done: "Finalizată",
  rejected: "Respinsă",
  cancelled: "Anulată",
};

/** Columns of the HR board, in order. */
export const REQUEST_BOARD: RequestStatus[] = ["new", "at_provider", "to_check", "to_sign", "done"];

export const ROUTE_LABELS: Record<RequestRoute, string> = { hr_only: "Doar HR", outsourcing: "Cu outsourcing (furnizor payroll)" };

/** Documents employees can ask for in a new company (HR can change them in the settings). */
export const DEFAULT_REQUEST_TYPES: { key: string; name: string; route: RequestRoute; templateCode?: string; askPeriod?: boolean }[] = [
  { key: "employee", name: "Adeverință de salariat", route: "hr_only", templateCode: "certificate_employee" },
  { key: "income", name: "Adeverință de venit", route: "outsourcing", askPeriod: true },
  { key: "doctor", name: "Adeverință pentru medicul de familie", route: "outsourcing" },
  { key: "contributions", name: "Adeverință de stagiu de cotizare", route: "outsourcing", askPeriod: true },
  { key: "seniority", name: "Adeverință de vechime", route: "outsourcing" },
  { key: "reges", name: "Extras REGES", route: "outsourcing" },
];

export type RequestAction = "validate" | "reject" | "cancel" | "provider_upload" | "return" | "accept" | "finalize";
export type RequestActor = "employee" | "hr" | "provider";

/**
 * The next status for an action, or null when the action is not allowed:
 *   hr_only:     new →(HR validates) to_sign →(HR uploads the signed scan) done
 *   outsourcing: new →(HR validates) at_provider →(provider uploads) to_check
 *                to_check →(HR returns) at_provider | →(HR accepts) to_sign →(HR uploads the signed scan) done
 * HR may reject a new request with a reason; the employee may cancel until it goes to the provider.
 */
export function nextRequestStatus(route: RequestRoute, status: RequestStatus, action: RequestAction, by: RequestActor): RequestStatus | null {
  if (by === "employee") return action === "cancel" && status === "new" ? "cancelled" : null;
  if (by === "provider") return action === "provider_upload" && status === "at_provider" && route === "outsourcing" ? "to_check" : null;
  switch (action) {
    case "validate":
      return status === "new" ? (route === "outsourcing" ? "at_provider" : "to_sign") : null;
    case "reject":
      return status === "new" || status === "to_check" ? "rejected" : null;
    case "return":
      return status === "to_check" ? "at_provider" : null;
    case "accept":
      return status === "to_check" ? "to_sign" : null;
    case "finalize":
      return status === "to_sign" ? "done" : null;
    case "cancel":
      return status === "new" ? "cancelled" : null;
    default:
      return null;
  }
}

/** Whole days since a date (the age of a request on the board). */
export function ageInDays(since: Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - since.getTime()) / 86_400_000));
}

// ---------- bank payment file (SPEC §6.15) ----------

export type PaymentLine = { name: string; iban: string | null; amount: number; employeeNo: string };
export type BankFile = { bytes: Buffer; fileName: string; mime: string };

export type BankExporter = {
  key: string;
  label: string;
  /** Build the file; lines are already checked (valid IBAN, amount > 0). */
  build: (lines: { name: string; iban: string; amount: number; employeeNo: string }[], ctx: { companyName: string; month: string; details: string }) => BankFile;
};

const csvCell = (s: string) => (/[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** Plain ASCII names for bank formats that do not accept diacritics. */
export const asciiName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 .,'-]/g, " ").replace(/\s+/g, " ").trim();

/**
 * Exporters, one per bank format. Which banks and formats are needed is an open
 * decision (SPEC §14.4): a generic CSV is provided; a bank is added by writing
 * one more entry here.
 */
export const BANK_EXPORTERS: BankExporter[] = [
  {
    key: "generic_csv",
    label: "Format generic (CSV: nume, IBAN, sumă, detalii)",
    build(lines, ctx) {
      const out = ["Nume beneficiar;IBAN;Suma;Detalii plata"];
      for (const l of lines) out.push([csvCell(asciiName(l.name)), l.iban, l.amount.toFixed(2), csvCell(ctx.details)].join(";"));
      return { bytes: Buffer.from(out.join("\r\n") + "\r\n", "utf8"), fileName: `Plata_salarii_${ctx.month}.csv`, mime: "text/csv; charset=utf-8" };
    },
  },
];

export function bankExporter(key: string): BankExporter | undefined {
  return BANK_EXPORTERS.find((e) => e.key === key);
}

/** Splits payment lines into payable ones and those HR must fix first (no or invalid IBAN, no amount). */
export function checkPayments(lines: PaymentLine[]): { ok: { name: string; iban: string; amount: number; employeeNo: string }[]; problems: { employeeNo: string; name: string; message: string }[]; total: number } {
  const ok: { name: string; iban: string; amount: number; employeeNo: string }[] = [];
  const problems: { employeeNo: string; name: string; message: string }[] = [];
  for (const l of lines) {
    if (!(l.amount > 0)) {
      problems.push({ employeeNo: l.employeeNo, name: l.name, message: "Restul de plată este 0." });
      continue;
    }
    if (!l.iban) {
      problems.push({ employeeNo: l.employeeNo, name: l.name, message: "IBAN-ul lipsește din profil." });
      continue;
    }
    const p = parseIban(l.iban);
    if (!p.ok) {
      problems.push({ employeeNo: l.employeeNo, name: l.name, message: `IBAN invalid: ${p.error}` });
      continue;
    }
    ok.push({ name: l.name, iban: p.iban, amount: Math.round(l.amount * 100) / 100, employeeNo: l.employeeNo });
  }
  return { ok, problems, total: Math.round(ok.reduce((s, l) => s + l.amount, 0) * 100) / 100 };
}
