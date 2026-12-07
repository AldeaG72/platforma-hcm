import "server-only";
import ExcelJS from "exceljs";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { DEFAULT_VARIABLE_TYPES, VARIABLE_KIND_LABELS } from "@/lib/variables";
import { withContext, type Tx } from "@/db/context";
import { bonusDecisionRecord, company, contract, monthlyVariableLine, person, termination, variableType } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { formatRo } from "@/lib/dates";
import { fullName } from "@/lib/personnel-labels";
import { MONTHS_RO, monthDays, monthNameRo } from "@/lib/timesheet";
import { companyValues, renderCompanyTemplate } from "./hr-documents";
import { AccessError } from "./leave";
import { errorsOf, type FieldErrors, type Result } from "./personnel";
import type { TimesheetActor } from "./timesheet";

// Monthly variables (SPEC §6.12): bonuses, advances, deductions… per contract and
// month, entered by hand or imported from the Excel template. HR only.

export { DEFAULT_VARIABLE_TYPES, VARIABLE_KIND_LABELS };

const hrOnly = (actor: TimesheetActor) => {
  if (!actor.isHr) throw new AccessError();
};

export async function ensureVariableTypes(tx: Tx, companyId: string) {
  const existing = await tx.select({ key: variableType.key }).from(variableType);
  const have = new Set(existing.map((e) => e.key));
  const missing = DEFAULT_VARIABLE_TYPES.filter((t) => !have.has(t.key));
  if (missing.length && !existing.length) await tx.insert(variableType).values(missing.map((t) => ({ ...t, companyId }))).onConflictDoNothing();
}

export async function listVariableTypes(actor: TimesheetActor) {
  hrOnly(actor);
  return withContext({ companyId: actor.companyId }, async (tx) => {
    await ensureVariableTypes(tx, actor.companyId);
    return tx.select().from(variableType).orderBy(asc(variableType.sortOrder), asc(variableType.name));
  });
}

const typeInput = z.object({
  name: z.string().trim().min(2, "Denumirea este obligatorie.").max(80),
  kind: z.enum(["earning", "deduction"], { message: "Alegeți tipul." }),
  inBonusDecision: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
});

export async function createVariableType(actor: TimesheetActor, raw: Record<string, unknown>): Promise<Result> {
  hrOnly(actor);
  const p = typeInput.safeParse(raw);
  if (!p.success) return { ok: false, fieldErrors: errorsOf(p.error) };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    await ensureVariableTypes(tx, actor.companyId);
    const dup = await tx.select({ id: variableType.id }).from(variableType).where(sql`lower(${variableType.name}) = lower(${p.data.name})`);
    if (dup.length) return { ok: false, fieldErrors: { name: ["Există deja un tip cu această denumire."] } };
    const key = `custom_${Date.now().toString(36)}`;
    const [row] = await tx
      .insert(variableType)
      .values({ companyId: actor.companyId, key, ...p.data, sortOrder: 200 })
      .returning();
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "variable_type.created", entityType: "variable_type", entityId: row.id, summary: row.name });
    return { ok: true };
  });
}

export async function setVariableTypeActive(actor: TimesheetActor, id: string, isActive: boolean) {
  hrOnly(actor);
  await withContext({ companyId: actor.companyId }, async (tx) => {
    const [t] = await tx.select().from(variableType).where(eq(variableType.id, id));
    if (!t || t.isActive === isActive) return;
    await tx.update(variableType).set({ isActive }).where(eq(variableType.id, id));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "variable_type.updated", entityType: "variable_type", entityId: id, summary: t.name, changes: { isActive: { old: t.isActive, new: isActive } } });
  });
}

/** Contracts that may receive variables in the month (in force on at least one day). */
async function monthContracts(tx: Tx, month: string) {
  const days = monthDays(month);
  const first = days[0];
  const last = days[days.length - 1];
  const rows = await tx
    .select({ c: contract, p: person, terminationDate: termination.terminationDate })
    .from(contract)
    .innerJoin(person, eq(person.id, contract.personId))
    .leftJoin(termination, eq(termination.contractId, contract.id))
    .where(sql`${contract.startDate} <= ${last} and (${termination.terminationDate} is null or ${termination.terminationDate} > ${first})`);
  return rows.sort((a, b) => fullName(a.p).localeCompare(fullName(b.p), "ro"));
}

export async function variablesPage(actor: TimesheetActor, month: string) {
  hrOnly(actor);
  return withContext({ companyId: actor.companyId }, async (tx) => {
    await ensureVariableTypes(tx, actor.companyId);
    const types = await tx.select().from(variableType).orderBy(asc(variableType.sortOrder), asc(variableType.name));
    const lines = await tx
      .select({ line: monthlyVariableLine, employeeNo: contract.employeeNo, lastName: person.lastName, firstName: person.firstName, cnp: person.cnp, typeName: variableType.name, kind: variableType.kind })
      .from(monthlyVariableLine)
      .innerJoin(contract, eq(contract.id, monthlyVariableLine.contractId))
      .innerJoin(person, eq(person.id, contract.personId))
      .innerJoin(variableType, eq(variableType.id, monthlyVariableLine.variableTypeId))
      .where(eq(monthlyVariableLine.month, month))
      .orderBy(asc(person.lastName), asc(person.firstName), asc(variableType.sortOrder));
    const contracts = (await monthContracts(tx, month)).map((r) => ({ id: r.c.id, label: `${fullName(r.p)} – marca ${r.c.employeeNo}` }));
    const totals: Record<string, number> = {};
    for (const l of lines) totals[l.typeName] = Math.round(((totals[l.typeName] ?? 0) + Number(l.line.amount)) * 100) / 100;
    return { types, lines, contracts, totals };
  });
}

const lineInput = z.object({
  contractId: z.string().uuid("Alegeți angajatul."),
  variableTypeId: z.string().uuid("Alegeți tipul."),
  amount: z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/\s/g, "").replace(",", ".") : v),
    z.coerce.number({ message: "Suma trebuie să fie un număr." }).positive("Suma trebuie să fie mai mare decât 0.").max(10_000_000, "Sumă prea mare."),
  ),
  note: z.string().trim().max(300).optional(),
});

async function checkLine(tx: Tx, month: string, v: z.infer<typeof lineInput>): Promise<FieldErrors> {
  const errors: FieldErrors = {};
  const allowed = new Set((await monthContracts(tx, month)).map((r) => r.c.id));
  if (!allowed.has(v.contractId)) errors.contractId = ["Contractul nu este în vigoare în această lună."];
  const [t] = await tx.select().from(variableType).where(eq(variableType.id, v.variableTypeId));
  if (!t || !t.isActive) errors.variableTypeId = ["Tipul nu este disponibil."];
  return errors;
}

export async function addVariable(actor: TimesheetActor, month: string, raw: Record<string, unknown>): Promise<Result> {
  hrOnly(actor);
  const p = lineInput.safeParse(raw);
  if (!p.success) return { ok: false, fieldErrors: errorsOf(p.error) };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const errors = await checkLine(tx, month, p.data);
    if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };
    const amount = Math.round(p.data.amount * 100) / 100;
    const [row] = await tx
      .insert(monthlyVariableLine)
      .values({ companyId: actor.companyId, month, contractId: p.data.contractId, variableTypeId: p.data.variableTypeId, amount, note: p.data.note || null, createdByName: actor.audit.name })
      .returning();
    const [c] = await tx.select({ employeeNo: contract.employeeNo }).from(contract).where(eq(contract.id, p.data.contractId));
    const [t] = await tx.select({ name: variableType.name }).from(variableType).where(eq(variableType.id, p.data.variableTypeId));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "variable.created", entityType: "monthly_variable_line", entityId: row.id, summary: `${monthNameRo(month)}: ${t.name} ${amount} lei, marca ${c.employeeNo}` });
    return { ok: true };
  });
}

export async function deleteVariable(actor: TimesheetActor, id: string) {
  hrOnly(actor);
  await withContext({ companyId: actor.companyId }, async (tx) => {
    const [l] = await tx
      .select({ line: monthlyVariableLine, employeeNo: contract.employeeNo, typeName: variableType.name })
      .from(monthlyVariableLine)
      .innerJoin(contract, eq(contract.id, monthlyVariableLine.contractId))
      .innerJoin(variableType, eq(variableType.id, monthlyVariableLine.variableTypeId))
      .where(eq(monthlyVariableLine.id, id));
    if (!l) return;
    await tx.delete(monthlyVariableLine).where(eq(monthlyVariableLine.id, id));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "variable.deleted", entityType: "monthly_variable_line", entityId: id, summary: `${monthNameRo(l.line.month)}: ${l.typeName} ${l.line.amount} lei, marca ${l.employeeNo}` });
  });
}

// ------------------------------------------------------------------ Excel (SPEC §12.2)

export const VARIABLE_COLUMNS = ["CNP", "Marcă", "Nume", "Tip variabilă", "Sumă (lei)", "Observații"] as const;

/** The import template, with one example row and the list of types. */
export async function variablesTemplate(actor: TimesheetActor): Promise<Buffer> {
  const types = (await listVariableTypes(actor)).filter((t) => t.isActive);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Variabile");
  ws.addRow([...VARIABLE_COLUMNS]).font = { bold: true };
  ws.addRow(["1900101000000", "0001", "Exemplu Nume (ștergeți acest rând)", types[0]?.name ?? "Primă", 500, "Rând exemplu"]);
  [16, 10, 30, 24, 12, 30].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const list = wb.addWorksheet("Tipuri");
  list.addRow(["Tipuri de variabile"]).font = { bold: true };
  for (const t of types) list.addRow([t.name]);
  list.getColumn(1).width = 30;
  for (let r = 2; r <= 500; r++) ws.getCell(r, 4).dataValidation = { type: "list", allowBlank: true, formulae: [`Tipuri!$A$2:$A$${types.length + 1}`] };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const cellStr = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text.trim();
    if ("result" in v) return cellStr(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((t) => t.text).join("").trim();
    return "";
  }
  return String(v).trim();
};

export type VariableImportResult = { ok: true; added: number } | { ok: false; message: string; issues: { row: number; message: string }[] };

/**
 * Imports variables from the template: all rows or none. The contract is found by
 * the marca (or by the CNP when the person has a single contract in force).
 */
export async function importVariables(actor: TimesheetActor, month: string, file: File | null): Promise<VariableImportResult> {
  hrOnly(actor);
  if (!file || file.size === 0) return { ok: false, message: "Alegeți fișierul Excel completat.", issues: [] };
  if (file.size > 5 * 1024 * 1024) return { ok: false, message: "Fișierul este prea mare (maximum 5 MB).", issues: [] };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(await file.arrayBuffer());
  } catch {
    return { ok: false, message: "Fișierul nu poate fi citit. Folosiți modelul descărcat din platformă (.xlsx).", issues: [] };
  }
  const ws = wb.getWorksheet("Variabile") ?? wb.worksheets[0];
  if (!ws) return { ok: false, message: "Fișierul nu conține nicio foaie.", issues: [] };
  const header = (ws.getRow(1).values as ExcelJS.CellValue[]).map(cellStr);
  const col = Object.fromEntries(VARIABLE_COLUMNS.map((h) => [h, header.indexOf(h)]));
  const missingCols = VARIABLE_COLUMNS.filter((h) => h !== "Observații" && h !== "Nume" && col[h] < 0);
  if (missingCols.length) return { ok: false, message: `Lipsesc coloanele: ${missingCols.join(", ")}.`, issues: [] };

  return withContext({ companyId: actor.companyId }, async (tx) => {
    await ensureVariableTypes(tx, actor.companyId);
    const types = await tx.select().from(variableType);
    const contracts = await monthContracts(tx, month);
    const byNo = new Map(contracts.map((r) => [r.c.employeeNo.trim().toLowerCase(), r]));
    const issues: { row: number; message: string }[] = [];
    const values: (typeof monthlyVariableLine.$inferInsert)[] = [];
    ws.eachRow((r, rowNo) => {
      if (rowNo === 1) return;
      const get = (h: (typeof VARIABLE_COLUMNS)[number]) => (col[h] >= 0 ? cellStr(r.getCell(col[h]).value) : "");
      const cnp = get("CNP");
      const no = get("Marcă");
      const typeName = get("Tip variabilă");
      const amountText = get("Sumă (lei)");
      if (!cnp && !no && !typeName && !amountText) return;
      if (get("Nume").toLowerCase().includes("ștergeți acest rând")) return;
      let found = no ? byNo.get(no.toLowerCase()) : undefined;
      if (!found && !no && cnp) {
        const matches = contracts.filter((x) => x.p.cnp === cnp);
        if (matches.length === 1) found = matches[0];
        else if (matches.length > 1) {
          issues.push({ row: rowNo, message: "Persoana are mai multe contracte: completați marca." });
          return;
        }
      }
      if (!found) {
        issues.push({ row: rowNo, message: no ? `Marca ${no} nu are contract în vigoare în ${monthNameRo(month)}.` : "Completați marca sau CNP-ul." });
        return;
      }
      if (no && cnp && found.p.cnp && found.p.cnp !== cnp) {
        issues.push({ row: rowNo, message: `CNP-ul nu corespunde mărcii ${no}.` });
        return;
      }
      const t = types.find((x) => x.isActive && x.name.toLowerCase() === typeName.toLowerCase());
      if (!t) {
        issues.push({ row: rowNo, message: typeName ? `Tipul „${typeName}” nu există (vedeți foaia Tipuri).` : "Completați tipul variabilei." });
        return;
      }
      const amount = Number(amountText.replace(/\s/g, "").replace(",", "."));
      if (!Number.isFinite(amount) || amount <= 0) {
        issues.push({ row: rowNo, message: "Suma trebuie să fie un număr mai mare decât 0." });
        return;
      }
      values.push({
        companyId: actor.companyId,
        month,
        contractId: found.c.id,
        variableTypeId: t.id,
        amount: Math.round(amount * 100) / 100,
        note: get("Observații").slice(0, 300) || null,
        source: "import",
        createdByName: actor.audit.name,
      });
    });
    if (issues.length) return { ok: false, message: "Fișierul nu a fost importat. Corectați rândurile de mai jos și încărcați-l din nou.", issues };
    if (!values.length) return { ok: false, message: "Fișierul nu conține niciun rând de importat.", issues: [] };
    await tx.insert(monthlyVariableLine).values(values);
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "variable.imported", entityType: "monthly_variable_line", summary: `${monthNameRo(month)}: ${values.length} rânduri importate din ${file.name}` });
    return { ok: true, added: values.length };
  });
}

/** The month's variables for the payroll provider (same columns as the template). */
export async function variablesWorkbook(actor: TimesheetActor, month: string): Promise<Buffer> {
  const { lines } = await variablesPage(actor, month);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Variabile");
  ws.addRow([...VARIABLE_COLUMNS]).font = { bold: true };
  for (const l of lines) ws.addRow([l.cnp ?? "", l.employeeNo, `${l.lastName} ${l.firstName}`, l.typeName, Number(l.line.amount), l.line.note ?? ""]);
  [16, 10, 30, 24, 12, 30].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  await withContext({ companyId: actor.companyId }, (tx) => recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "variable.exported", entityType: "monthly_variable_line", summary: `Variabile ${monthNameRo(month)} (${lines.length} rânduri)` }));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ------------------------------------------------------------------ bonus decision

const money = (v: number) => v.toLocaleString("ro-RO", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** What the bonus decision of the month would contain: the variables of types marked for it. */
export async function bonusDecisionPreview(actor: TimesheetActor, month: string) {
  hrOnly(actor);
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const rows = await tx
      .select({ contractId: contract.id, lastName: person.lastName, firstName: person.firstName, employeeNo: contract.employeeNo, amount: monthlyVariableLine.amount })
      .from(monthlyVariableLine)
      .innerJoin(variableType, eq(variableType.id, monthlyVariableLine.variableTypeId))
      .innerJoin(contract, eq(contract.id, monthlyVariableLine.contractId))
      .innerJoin(person, eq(person.id, contract.personId))
      .where(and(eq(monthlyVariableLine.month, month), eq(variableType.inBonusDecision, true)))
      .orderBy(asc(person.lastName), asc(person.firstName));
    const byContract = new Map<string, { name: string; employeeNo: string; amount: number }>();
    for (const r of rows) {
      const cur = byContract.get(r.contractId) ?? { name: `${r.lastName} ${r.firstName}`, employeeNo: r.employeeNo, amount: 0 };
      cur.amount = Math.round((cur.amount + Number(r.amount)) * 100) / 100;
      byContract.set(r.contractId, cur);
    }
    const list = [...byContract.values()];
    return { list, total: Math.round(list.reduce((s, r) => s + r.amount, 0) * 100) / 100 };
  });
}

const decisionInput = z.object({
  nr_decizie: z.string().trim().min(1, "Numărul deciziei este obligatoriu.").max(40),
  data_decizie: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data deciziei este obligatorie."),
});

/**
 * The bonus decision (Decizie_prima.docx) for the month, rendered on request from
 * the variables. The number and date are kept for the payroll package; the values
 * used are in the audit log (de confirmat: whether it should get a register number).
 */
export async function bonusDecision(actor: TimesheetActor, month: string, raw: Record<string, unknown>): Promise<Result<{ bytes: Buffer; fileName: string }>> {
  hrOnly(actor);
  const p = decisionInput.safeParse(raw);
  if (!p.success) return { ok: false, fieldErrors: errorsOf(p.error) };
  const { list, total } = await bonusDecisionPreview(actor, month);
  if (!list.length) return { ok: false, fieldErrors: {}, message: "Nu există prime în această lună (tipuri marcate pentru decizia de primă)." };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [co] = await tx.select().from(company).where(eq(company.id, actor.companyId));
    const data = {
      ...companyValues(co),
      nr_decizie: p.data.nr_decizie,
      data_decizie: formatRo(p.data.data_decizie),
      luna_prime: MONTHS_RO[Number(month.slice(5, 7)) - 1],
      an_prime: month.slice(0, 4),
      total_prime: money(total),
      prime: list.map((r, i) => ({ nr_crt: String(i + 1), angajat_nume: r.name, valoare_prima: money(r.amount) })),
    };
    const { bytes, version } = await renderCompanyTemplate(tx, "bonus_decision", data);
    // Kept so the decision goes into the monthly payroll package (SPEC §6.14).
    await tx
      .insert(bonusDecisionRecord)
      .values({ companyId: actor.companyId, month, number: p.data.nr_decizie, decisionDate: p.data.data_decizie, createdByName: actor.audit.name })
      .onConflictDoUpdate({ target: [bonusDecisionRecord.companyId, bonusDecisionRecord.month], set: { number: p.data.nr_decizie, decisionDate: p.data.data_decizie, createdByName: actor.audit.name, createdAt: new Date() } });
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "bonus_decision.generated",
      entityType: "company",
      entityId: actor.companyId,
      summary: `Decizie de primă nr. ${p.data.nr_decizie}/${data.data_decizie} – ${monthNameRo(month)}: ${list.length} angajați, total ${data.total_prime} lei${version ? ` (model v${version})` : ""}`,
    });
    return { ok: true, bytes, fileName: `Decizie_prima_${month}_nr_${p.data.nr_decizie.replace(/[^A-Za-z0-9-]+/g, "_")}.docx` };
  });
}

