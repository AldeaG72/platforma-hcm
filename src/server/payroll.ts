import "server-only";
import ExcelJS from "exceljs";
import PizZip from "pizzip";
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, or } from "drizzle-orm";
import { withContext, type Tx } from "@/db/context";
import {
  bonusDecisionRecord,
  company,
  contract,
  contractChange,
  documentCategory,
  employeeDocument,
  generatedDocument,
  leaveRequest,
  leaveType,
  payrollFile,
  payrollMessage,
  payrollMonth,
  payrollStatement,
  payrollStatementLine,
  person,
  suspension,
  termination,
  timesheet,
} from "@/db/schema";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { formatRo } from "@/lib/dates";
import {
  bankExporter,
  canDecideStatement,
  canUploadStatement,
  checkPayments,
  checkStatement,
  matchFile,
  parseAmount,
  PAYROLL_STATUS_LABELS,
  STATEMENT_COLUMNS,
  STATEMENT_EXAMPLE,
  STATEMENT_HEADERS,
  type ContractInMonth,
  type PayrollStatus,
  type StatementKey,
  type StatementRow,
} from "@/lib/payroll";
import { CONTRACT_FIELDS, fullName } from "@/lib/personnel-labels";
import { MONTHS_RO, monthNameRo, valueOn } from "@/lib/timesheet";
import { readPrivateFile, removePrivateFile, sniffType, writePrivateFile } from "./documents";
import { AccessError } from "./leave";
import { ensureDocumentCategories } from "./personnel";
import { contractsInMonth, exportTimesheet, monthBounds } from "./timesheet";
import { bonusDecision, variablesWorkbook } from "./variables";

// The payroll month (SPEC §6.14): HR validates the timesheet → the provider
// downloads the monthly package → uploads the payroll statement → HR approves it
// (or returns it with a message). Payslips are matched by employee number and
// published to the employees; the bank payment file comes from the approved statement.

export type PayrollActor = { audit: AuditActor; companyId: string; role: "hr" | "provider" };

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_UPLOAD = 50 * 1024 * 1024;
const MAX_PDF = 10 * 1024 * 1024;
const hrOnly = (a: PayrollActor) => {
  if (a.role !== "hr") throw new AccessError();
};
/** The timesheet / variables services work for HR; the provider is entitled to their exports. */
const asHr = (a: PayrollActor) => ({ audit: a.audit, companyId: a.companyId, personId: null, isHr: true });
const safe = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 100);

async function monthRow(tx: Tx, month: string) {
  const [row] = await tx.select().from(payrollMonth).where(eq(payrollMonth.month, month));
  if (row) return row;
  // A month validated before the payroll month existed (or created by the seed).
  const [sheet] = await tx.select().from(timesheet).where(and(eq(timesheet.month, month), eq(timesheet.status, "validated")));
  if (!sheet) return null;
  await tx.insert(payrollMonth).values({ companyId: sheet.companyId, month }).onConflictDoNothing();
  return (await tx.select().from(payrollMonth).where(eq(payrollMonth.month, month)))[0] ?? null;
}

async function setStatus(tx: Tx, id: string, status: PayrollStatus, extra: Partial<typeof payrollMonth.$inferInsert> = {}) {
  await tx.update(payrollMonth).set({ status, updatedAt: new Date(), ...extra }).where(eq(payrollMonth.id, id));
}

/** Contracts in force in the month with the base salary of the profile on their last day in it. */
async function contractsForStatement(tx: Tx, month: string): Promise<ContractInMonth[]> {
  const { last } = monthBounds(month);
  const list = await contractsInMonth(tx, month);
  if (!list.length) return [];
  const people = await tx.select({ id: person.id, lastName: person.lastName, firstName: person.firstName, cnp: person.cnp }).from(person).where(inArray(person.id, [...new Set(list.map((c) => c.personId))]));
  const changes = await tx.select().from(contractChange).where(and(inArray(contractChange.contractId, list.map((c) => c.id)), eq(contractChange.field, "baseSalary")));
  return list.map((c) => {
    const p = people.find((x) => x.id === c.personId)!;
    const day = c.lastDay && c.lastDay < last ? c.lastDay : last;
    const salary = valueOn(String(c.baseSalary), changes.filter((ch) => ch.contractId === c.id), day);
    return { id: c.id, employeeNo: c.employeeNo, cnp: p.cnp, name: fullName(p), baseSalary: Number(salary ?? c.baseSalary) };
  });
}

// ---------------------------------------------------------------- overview

/** Months with a payroll month, newest first. */
export async function payrollMonths(actor: PayrollActor) {
  return withContext({ companyId: actor.companyId }, (tx) => tx.select().from(payrollMonth).orderBy(desc(payrollMonth.month)));
}

/** Everything the payroll month screen shows (HR and provider). */
export async function payrollMonthView(actor: PayrollActor, month: string) {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const [sheet] = await tx.select().from(timesheet).where(eq(timesheet.month, month));
    const pm = await monthRow(tx, month);
    if (!pm) return { month, timesheetStatus: sheet?.status ?? null, payroll: null };
    const statements = await tx.select().from(payrollStatement).where(eq(payrollStatement.payrollMonthId, pm.id)).orderBy(desc(payrollStatement.createdAt));
    const current = statements.find((s) => s.isCurrent) ?? null;
    const lines = current ? await tx.select().from(payrollStatementLine).where(eq(payrollStatementLine.statementId, current.id)).orderBy(asc(payrollStatementLine.name)) : [];
    const totals = Object.fromEntries(STATEMENT_COLUMNS.map((c) => [c.key, Math.round(lines.reduce((s, l) => s + Number(l[c.key] ?? 0), 0) * 100) / 100])) as Record<StatementKey, number>;
    const files = await tx
      .select({ f: payrollFile, employeeNo: contract.employeeNo, lastName: person.lastName, firstName: person.firstName })
      .from(payrollFile)
      .leftJoin(contract, eq(contract.id, payrollFile.contractId))
      .leftJoin(person, eq(person.id, contract.personId))
      .where(eq(payrollFile.payrollMonthId, pm.id))
      .orderBy(asc(payrollFile.kind), asc(payrollFile.fileName));
    const messages = await tx.select().from(payrollMessage).where(eq(payrollMessage.payrollMonthId, pm.id)).orderBy(asc(payrollMessage.createdAt));
    const [decision] = await tx.select().from(bonusDecisionRecord).where(eq(bonusDecisionRecord.month, month));
    const contracts = await contractsInMonth(tx, month);
    const status = pm.status as PayrollStatus;
    return {
      month,
      timesheetStatus: sheet?.status ?? null,
      payroll: {
        ...pm,
        status,
        statusLabel: PAYROLL_STATUS_LABELS[status],
        canUpload: canUploadStatement(status),
        canDecide: canDecideStatement(status),
        current,
        history: statements.filter((s) => !s.isCurrent),
        lines,
        totals,
        files: files.map((r) => ({ ...r.f, employeeNo: r.employeeNo, personName: r.lastName ? fullName({ lastName: r.lastName, firstName: r.firstName! }) : null })),
        messages,
        decision: decision ?? null,
        contractOptions: contracts.map((c) => ({ id: c.id, employeeNo: c.employeeNo })),
      },
    };
  });
}

// ---------------------------------------------------------------- package

/** Changes of the month (SPEC §6.14): hires, contract changes, suspensions, terminations. */
async function monthChanges(tx: Tx, month: string) {
  const { first, last } = monthBounds(month);
  const people = new Map((await tx.select({ id: person.id, lastName: person.lastName, firstName: person.firstName, cnp: person.cnp }).from(person)).map((p) => [p.id, p]));
  const contracts = new Map((await tx.select().from(contract)).map((c) => [c.id, c]));
  const who = (contractId: string) => {
    const c = contracts.get(contractId)!;
    const p = people.get(c.personId)!;
    return { employeeNo: c.employeeNo, name: fullName(p), cnp: p.cnp ?? "", personId: p.id };
  };
  const out: { type: string; date: string; employeeNo: string; name: string; cnp: string; details: string; personId: string; contractId: string }[] = [];
  for (const c of contracts.values()) if (c.startDate >= first && c.startDate <= last) out.push({ type: "Angajare", date: c.startDate, ...who(c.id), contractId: c.id, details: `${c.jobTitle}, salariu de bază ${c.baseSalary} lei, CIM nr. ${c.number}` });
  const changes = await tx.select().from(contractChange).where(and(eq(contractChange.status, "applied"), gte(contractChange.effectiveDate, first), lte(contractChange.effectiveDate, last)));
  for (const ch of changes) {
    const label = (CONTRACT_FIELDS as Record<string, { label: string }>)[ch.field]?.label ?? ch.field;
    out.push({ type: ch.addendumNo ? `Act adițional AA${ch.addendumNo}` : "Modificare contract", date: ch.effectiveDate, ...who(ch.contractId), contractId: ch.contractId, details: `${label}: ${ch.oldValue ?? "—"} → ${ch.newValue ?? "—"}` });
  }
  const susp = await tx.select().from(suspension).where(or(and(gte(suspension.startDate, first), lte(suspension.startDate, last)), and(gte(suspension.resumedOn, first), lte(suspension.resumedOn, last))));
  for (const s of susp) {
    if (s.startDate >= first && s.startDate <= last) out.push({ type: "Suspendare", date: s.startDate, ...who(s.contractId), contractId: s.contractId, details: `${s.title} (${s.legalBasis})` });
    if (s.resumedOn && s.resumedOn >= first && s.resumedOn <= last) out.push({ type: "Încetarea suspendării", date: s.resumedOn, ...who(s.contractId), contractId: s.contractId, details: s.title });
  }
  const terms = await tx.select().from(termination).where(and(gte(termination.terminationDate, first), lte(termination.terminationDate, last)));
  for (const t of terms) out.push({ type: "Încetare", date: t.terminationDate, ...who(t.contractId), contractId: t.contractId, details: `${t.legalBasis}; ultima zi lucrată ${formatRo(t.lastWorkedDay)}; CO de compensat ${t.leaveToCompensate} zile` });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "ro"));
}

async function sheetOf<T extends Record<string, unknown>>(title: string, columns: { header: string; key: keyof T & string; width?: number }[], rows: T[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Platforma HCM";
  const ws = wb.addWorksheet(title);
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 18 }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * The monthly package (SPEC §6.14) as one ZIP: timesheet (classic + attendance),
 * meal tickets, variables and the bonus decision, the month's changes with their
 * signed documents, and the medical leave with the certificates. The provider's
 * first download moves the month to "descărcat de payroll".
 */
export async function payrollPackage(actor: PayrollActor, month: string): Promise<{ bytes: Buffer; fileName: string } | { error: string }> {
  const pre = await withContext({ companyId: actor.companyId }, async (tx) => {
    const pm = await monthRow(tx, month);
    const [co] = await tx.select().from(company).where(eq(company.id, actor.companyId));
    const [decision] = await tx.select().from(bonusDecisionRecord).where(eq(bonusDecisionRecord.month, month));
    return { pm, co, decision };
  });
  if (!pre.pm) return { error: "Pontajul lunii nu a fost validat de HR: pachetul nu este încă disponibil." };
  const hr = asHr(actor);
  const zip = new PizZip();
  const add = (name: string, bytes: Buffer | Uint8Array) => zip.file(name, bytes);

  for (const [format, name] of [
    ["classic", "01_Pontaj_clasic.xlsx"],
    ["attendance", "02_Condica_de_prezenta.xlsx"],
    ["meal_tickets", "03_Tichete_de_masa.xlsx"],
  ] as const) {
    const r = await exportTimesheet(hr, month, { format });
    if ("bytes" in r) add(name, r.bytes);
  }
  add("04_Variabilele_lunii.xlsx", await variablesWorkbook(hr, month));
  if (pre.decision) {
    const d = await bonusDecision(hr, month, { nr_decizie: pre.decision.number, data_decizie: pre.decision.decisionDate });
    if (d.ok) add(`05_${d.fileName}`, d.bytes);
  }

  const files = await withContext({ companyId: actor.companyId }, async (tx) => {
    const { first, last } = monthBounds(month);
    const changes = await monthChanges(tx, month);
    const contractIds = [...new Set(changes.map((c) => c.contractId))];
    const signed = contractIds.length
      ? await tx
          .select({ title: generatedDocument.title, storageKey: employeeDocument.storageKey, fileName: employeeDocument.fileName, employeeNo: contract.employeeNo })
          .from(generatedDocument)
          .innerJoin(employeeDocument, eq(employeeDocument.id, generatedDocument.signedDocumentId))
          .innerJoin(contract, eq(contract.id, generatedDocument.contractId))
          .where(and(inArray(generatedDocument.contractId, contractIds), eq(generatedDocument.status, "signed"), inArray(generatedDocument.sourceKind, ["contract", "addendum", "suspension", "resumption", "termination", "liquidation"])))
      : [];
    const sick = await tx
      .select({ r: leaveRequest, employeeNo: contract.employeeNo, lastName: person.lastName, firstName: person.firstName, cnp: person.cnp, storageKey: employeeDocument.storageKey, fileName: employeeDocument.fileName })
      .from(leaveRequest)
      .innerJoin(leaveType, eq(leaveType.id, leaveRequest.leaveTypeId))
      .innerJoin(contract, eq(contract.id, leaveRequest.contractId))
      .innerJoin(person, eq(person.id, leaveRequest.personId))
      .leftJoin(employeeDocument, eq(employeeDocument.id, leaveRequest.documentId))
      .where(and(eq(leaveType.key, "cm"), eq(leaveRequest.status, "approved"), lte(leaveRequest.startDate, last), gte(leaveRequest.endDate, first)))
      .orderBy(asc(person.lastName));
    return { changes, signed, sick };
  });

  add(
    "06_Modificarile_lunii.xlsx",
    await sheetOf(
      "Modificări",
      [
        { header: "Data", key: "date", width: 12 },
        { header: "Tip", key: "type", width: 24 },
        { header: "Marcă", key: "employeeNo", width: 10 },
        { header: "Nume", key: "name", width: 26 },
        { header: "CNP", key: "cnp", width: 16 },
        { header: "Detalii", key: "details", width: 70 },
      ],
      files.changes.map((c) => ({ ...c, date: formatRo(c.date) })),
    ),
  );
  for (const s of files.signed) {
    try {
      add(`06_Documente_semnate/${safe(s.employeeNo)}_${safe(s.title)}.${s.fileName.split(".").pop() ?? "pdf"}`, await readPrivateFile(s.storageKey));
    } catch {
      /* a missing file is skipped; the report still lists the change */
    }
  }
  add(
    "07_Concedii_medicale.xlsx",
    await sheetOf(
      "Concedii medicale",
      [
        { header: "Marcă", key: "employeeNo", width: 10 },
        { header: "Nume", key: "name", width: 26 },
        { header: "CNP", key: "cnp", width: 16 },
        { header: "De la", key: "from", width: 12 },
        { header: "Până la", key: "to", width: 12 },
        { header: "Zile", key: "days", width: 8 },
        { header: "Serie", key: "series", width: 10 },
        { header: "Număr", key: "number", width: 12 },
        { header: "Cod indemnizație", key: "code", width: 16 },
        { header: "Original primit", key: "original", width: 14 },
      ],
      files.sick.map((s) => ({
        employeeNo: s.employeeNo,
        name: fullName({ lastName: s.lastName, firstName: s.firstName }),
        cnp: s.cnp ?? "",
        from: formatRo(s.r.startDate),
        to: formatRo(s.r.endDate),
        days: s.r.days,
        series: s.r.sickSeries ?? "",
        number: s.r.sickNumber ?? "",
        code: s.r.sickCode ?? "",
        original: s.r.sickOriginalReceivedOn ? formatRo(s.r.sickOriginalReceivedOn) : "nu",
      })),
    ),
  );
  for (const s of files.sick) {
    if (!s.storageKey) continue;
    try {
      add(`07_Certificate_medicale/${safe(s.employeeNo)}_${s.r.startDate}_${safe(s.r.sickSeries ?? "")}${safe(s.r.sickNumber ?? "")}.${s.fileName?.split(".").pop() ?? "pdf"}`, await readPrivateFile(s.storageKey));
    } catch {
      /* skipped */
    }
  }

  const bytes = zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
  await withContext({ companyId: actor.companyId }, async (tx) => {
    if (actor.role === "provider" && pre.pm!.status === "timesheet_validated") await setStatus(tx, pre.pm!.id, "downloaded", { downloadedAt: new Date() });
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "payroll.package_downloaded",
      entityType: "payroll_month",
      entityId: pre.pm!.id,
      summary: `Pachetul lunii ${monthNameRo(month)} descărcat (${actor.role === "provider" ? "furnizor payroll" : "HR"}): ${files.changes.length} modificări, ${files.sick.length} concedii medicale`,
    });
  });
  return { bytes, fileName: `Pachet_${safe(pre.co.name)}_${month}.zip` };
}

// ---------------------------------------------------------------- statement

/** The statement template (SPEC §12.3): identification of every contract in force, with an example row. */
export async function statementTemplate(actor: PayrollActor, month: string): Promise<Buffer> {
  const contracts = await withContext({ companyId: actor.companyId }, (tx) => contractsForStatement(tx, month));
  const wb = new ExcelJS.Workbook();
  wb.creator = "Platforma HCM";
  const ws = wb.addWorksheet("Stat de plată");
  ws.addRow([...STATEMENT_HEADERS]).font = { bold: true };
  ws.getRow(1).alignment = { wrapText: true, vertical: "top" };
  ws.getRow(1).height = 32;
  const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  const example = ws.addRow(["1900101000000", "EXEMPLU", "Rând exemplu (se ignoră la încărcare)", m, y, ...STATEMENT_COLUMNS.map((c) => STATEMENT_EXAMPLE[c.key])]);
  example.font = { italic: true, color: { argb: "FF888888" } };
  // Prefilled: identification and the base salary of the profile (the provider checks it against its own data).
  const salaryAt = 5 + STATEMENT_COLUMNS.findIndex((c) => c.key === "baseSalary");
  for (const c of contracts) {
    const row: (string | number | null)[] = [c.cnp ?? "", c.employeeNo, c.name, m, y];
    row[salaryAt] = c.baseSalary;
    ws.addRow(row);
  }
  ws.columns.forEach((col, i) => (col.width = i === 2 ? 28 : 13));
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: 1 }];
  const help = wb.addWorksheet("Instrucțiuni");
  for (const line of [
    "Un rând pe contract și lună. Marca identifică contractul; CNP-ul trebuie să corespundă mărcii.",
    "Sumele în lei, cu zecimale (ex. 1234,56). Rândul „EXEMPLU” se ignoră.",
    "La încărcare platforma verifică: mărcile există și sunt active în lună, nu lipsesc angajați,",
    "brut − CAS − CASS − impozit = net, net − rețineri = rest de plată, brut + CAM = cost total,",
    "salariul de bază = ultimul salariu din profil. Statul devine final după aprobarea HR.",
  ])
    help.addRow([line]);
  help.getColumn(1).width = 110;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export type StatementUploadResult = { ok: true; differences: number } | { ok: false; message: string; issues: { row?: number; message: string }[] };

/** Reads, checks and stores the payroll statement (SPEC §6.14). All rows or none. */
export async function uploadStatement(actor: PayrollActor, month: string, file: File | null): Promise<StatementUploadResult> {
  if (!file || file.size === 0) return { ok: false, message: "Alegeți fișierul Excel al statului.", issues: [] };
  if (file.size > 10 * 1024 * 1024) return { ok: false, message: "Fișierul este prea mare (maximum 10 MB).", issues: [] };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load((await file.arrayBuffer()) as ArrayBuffer);
  } catch {
    return { ok: false, message: "Fișierul nu poate fi citit. Folosiți modelul descărcat din platformă (.xlsx).", issues: [] };
  }
  const ws = wb.worksheets[0];
  if (!ws) return { ok: false, message: "Fișierul nu conține nicio foaie.", issues: [] };
  const header = new Map<string, number>();
  ws.getRow(1).eachCell((cell, col) => header.set(norm(String(cell.value ?? "")), col));
  const missing = STATEMENT_HEADERS.filter((h) => !header.has(norm(h)));
  if (missing.length) return { ok: false, message: `Lipsesc coloanele: ${missing.join(", ")}.`, issues: [] };
  const col = (h: string) => header.get(norm(h))!;
  const text = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" && v && "text" in v ? String((v as { text: unknown }).text) : String(v)).trim();

  const rows: StatementRow[] = [];
  const issues: { row: number; message: string }[] = [];
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const employeeNo = text(r.getCell(col("Marcă")).value);
    const cnp = text(r.getCell(col("CNP")).value).replace(/\s/g, "");
    const name = text(r.getCell(col("Nume")).value);
    if (!employeeNo && !cnp && !name) return;
    if (employeeNo.toUpperCase() === "EXEMPLU") return;
    const lunaRaw = text(r.getCell(col("Luna")).value).toLowerCase();
    const an = text(r.getCell(col("Anul")).value);
    const luna = /^\d{1,2}$/.test(lunaRaw) ? Number(lunaRaw) : MONTHS_RO.indexOf(lunaRaw) + 1;
    const rowMonth = luna >= 1 && luna <= 12 && /^\d{4}$/.test(an) ? `${an}-${String(luna).padStart(2, "0")}` : lunaRaw || an ? "invalid" : "";
    if (rowMonth === "invalid") issues.push({ row: n, message: "Luna sau anul nu sunt valide." });
    const values: StatementRow["values"] = {};
    for (const c of STATEMENT_COLUMNS) {
      const v = parseAmount(r.getCell(col(c.header)).value);
      if (v === "invalid") issues.push({ row: n, message: `„${c.header}” nu este un număr.` });
      else values[c.key] = v;
    }
    rows.push({ row: n, cnp, employeeNo, name, month: rowMonth === "invalid" ? "" : rowMonth, values });
  });
  if (issues.length) return { ok: false, message: "Statul nu a fost încărcat. Corectați rândurile de mai jos.", issues };
  if (!rows.length) return { ok: false, message: "Fișierul nu conține niciun rând de stat.", issues: [] };

  return withContext({ companyId: actor.companyId }, async (tx): Promise<StatementUploadResult> => {
    const pm = await monthRow(tx, month);
    if (!pm) return { ok: false, message: "Pontajul lunii nu a fost validat de HR.", issues: [] };
    if (!canUploadStatement(pm.status as PayrollStatus)) return { ok: false, message: "Statul lunii a fost deja aprobat de HR.", issues: [] };
    const contracts = await contractsForStatement(tx, month);
    const check = checkStatement(rows, contracts, month);
    if (check.errors.length) return { ok: false, message: "Statul nu a fost încărcat. Corectați rândurile de mai jos.", issues: check.errors.map((e) => ({ row: e.row, message: e.name ? `${e.name}: ${e.message}` : e.message })) };
    await tx.update(payrollStatement).set({ isCurrent: false }).where(eq(payrollStatement.payrollMonthId, pm.id));
    const [st] = await tx
      .insert(payrollStatement)
      .values({ companyId: actor.companyId, payrollMonthId: pm.id, fileName: file.name.slice(0, 200), differences: check.differences, uploadedByName: actor.audit.name, uploadedByRole: actor.role })
      .returning({ id: payrollStatement.id });
    await tx.insert(payrollStatementLine).values(
      check.lines.map((l) => ({
        companyId: actor.companyId,
        statementId: st.id,
        contractId: l.contractId,
        employeeNo: l.employeeNo,
        cnp: l.cnp || contracts.find((c) => c.id === l.contractId)?.cnp || null,
        name: contracts.find((c) => c.id === l.contractId)?.name ?? l.name,
        ...Object.fromEntries(STATEMENT_COLUMNS.map((c) => [c.key, l.values[c.key] ?? null])),
      })),
    );
    await setStatus(tx, pm.id, "statement_uploaded");
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "payroll.statement_uploaded",
      entityType: "payroll_month",
      entityId: pm.id,
      summary: `Stat ${monthNameRo(month)} încărcat (${file.name}): ${check.lines.length} rânduri, ${check.differences.length} diferențe`,
    });
    return { ok: true, differences: check.differences.length };
  });
}

/** HR approves the statement or returns it to the provider with a message. */
export async function decideStatement(actor: PayrollActor, month: string, decision: "approve" | "return", message: string): Promise<{ ok: true } | { ok: false; message: string }> {
  hrOnly(actor);
  const text = message.trim().slice(0, 4000);
  if (decision === "return" && !text) return { ok: false, message: "Scrieți ce trebuie corectat." };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const pm = await monthRow(tx, month);
    if (!pm || !canDecideStatement(pm.status as PayrollStatus)) return { ok: false, message: "Nu există un stat încărcat care să aștepte aprobarea." };
    if (decision === "approve") await setStatus(tx, pm.id, "approved", { approvedAt: new Date(), approvedByName: actor.audit.name });
    else await setStatus(tx, pm.id, "returned");
    if (text) await tx.insert(payrollMessage).values({ companyId: actor.companyId, payrollMonthId: pm.id, authorName: actor.audit.name, authorRole: "hr", body: decision === "return" ? `Stat returnat: ${text}` : text });
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: decision === "approve" ? "payroll.statement_approved" : "payroll.statement_returned",
      entityType: "payroll_month",
      entityId: pm.id,
      summary: `Stat ${monthNameRo(month)} ${decision === "approve" ? "aprobat" : "returnat furnizorului"}${text ? `: ${text.slice(0, 200)}` : ""}`,
    });
    return { ok: true };
  });
}

export async function statementWorkbook(actor: PayrollActor, month: string): Promise<{ bytes: Buffer; fileName: string } | null> {
  const view = await payrollMonthView(actor, month);
  if (!view.payroll?.current) return null;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Stat de plată");
  ws.addRow(["Marcă", "Nume", "CNP", ...STATEMENT_COLUMNS.map((c) => c.header)]).font = { bold: true };
  for (const l of view.payroll.lines) ws.addRow([l.employeeNo, l.name, l.cnp ?? "", ...STATEMENT_COLUMNS.map((c) => l[c.key])]);
  ws.addRow(["", "Total", "", ...STATEMENT_COLUMNS.map((c) => view.payroll!.totals[c.key])]).font = { bold: true };
  ws.columns.forEach((col, i) => (col.width = i === 1 ? 28 : 13));
  await withContext({ companyId: actor.companyId }, (tx) =>
    recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "payroll.statement_exported", entityType: "payroll_month", entityId: view.payroll!.id, summary: `Stat ${monthNameRo(month)} exportat` }),
  );
  return { bytes: Buffer.from(await wb.xlsx.writeBuffer()), fileName: `Stat_${month}.xlsx` };
}

// ---------------------------------------------------------------- messages

export async function addPayrollMessage(actor: PayrollActor, month: string, body: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const text = body.trim().slice(0, 4000);
  if (!text) return { ok: false, message: "Scrieți mesajul." };
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const pm = await monthRow(tx, month);
    if (!pm) return { ok: false, message: "Luna de salarizare nu a început: pontajul nu este validat." };
    await tx.insert(payrollMessage).values({ companyId: actor.companyId, payrollMonthId: pm.id, authorName: actor.audit.name, authorRole: actor.role, body: text });
    return { ok: true };
  });
}

// ---------------------------------------------------------------- payslips and documents

/** PDFs from the uploaded files and ZIP archives (folders inside the archive are ignored). */
function collectPdfs(files: { name: string; bytes: Uint8Array }[]): { pdfs: { name: string; bytes: Uint8Array }[]; skipped: string[] } {
  const pdfs: { name: string; bytes: Uint8Array }[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      let zip: PizZip;
      try {
        zip = new PizZip(f.bytes);
      } catch {
        skipped.push(`${f.name} (arhivă care nu poate fi citită)`);
        continue;
      }
      for (const entry of Object.values(zip.files)) {
        if (entry.dir || entry.name.startsWith("__MACOSX/")) continue;
        const name = entry.name.replace(/^.*\//, "");
        const bytes = entry.asUint8Array();
        if (sniffType(bytes) === "application/pdf" && bytes.length <= MAX_PDF) pdfs.push({ name, bytes });
        else skipped.push(`${name} (nu este PDF sau depășește 10 MB)`);
      }
    } else if (sniffType(f.bytes) === "application/pdf" && f.bytes.length <= MAX_PDF) pdfs.push(f);
    else skipped.push(`${f.name} (nu este PDF sau depășește 10 MB)`);
  }
  return { pdfs, skipped };
}

export type FilesUploadResult = { ok: true; matched: number; unmatched: string[]; skipped: string[] } | { ok: false; message: string };

/**
 * Uploads payslips (or per-employee documents) for the month: several PDFs or a
 * ZIP. Each file is matched to a contract by the employee number (or CNP) at the
 * start of its name and waits for publication (SPEC §6.14, §7.10).
 */
export async function uploadPayrollFiles(actor: PayrollActor, month: string, kind: "payslip" | "document", files: File[], title: string): Promise<FilesUploadResult> {
  const real = files.filter((f) => f && f.size > 0);
  if (!real.length) return { ok: false, message: "Alegeți fișierele (PDF sau o arhivă ZIP)." };
  if (real.reduce((s, f) => s + f.size, 0) > MAX_UPLOAD) return { ok: false, message: "Fișierele depășesc 50 MB în total." };
  if (kind === "document" && !title.trim()) return { ok: false, message: "Scrieți denumirea documentului (ex. Adeverință de stagiu de cotizare)." };
  const { pdfs, skipped } = collectPdfs(await Promise.all(real.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
  if (!pdfs.length) return { ok: false, message: `Niciun fișier PDF de încărcat.${skipped.length ? ` Ignorate: ${skipped.join("; ")}.` : ""}` };
  const pm = await withContext({ companyId: actor.companyId }, (tx) => monthRow(tx, month));
  if (!pm) return { ok: false, message: "Luna de salarizare nu a început: pontajul nu este validat." };
  const keys: { name: string; key: string; size: number }[] = [];
  for (const p of pdfs) keys.push({ name: p.name, key: await writePrivateFile(p.bytes), size: p.bytes.length });
  const docTitle = kind === "payslip" ? `Fluturaș de salariu – ${monthNameRo(month)}` : `${title.trim().slice(0, 150)} – ${monthNameRo(month)}`;
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const contracts = await tx.select({ id: contract.id, employeeNo: contract.employeeNo, cnp: person.cnp }).from(contract).innerJoin(person, eq(person.id, contract.personId));
    const unmatched: string[] = [];
    let matched = 0;
    for (const k of keys) {
      const contractId = matchFile(k.name, contracts);
      if (contractId) matched++;
      else unmatched.push(k.name);
      await tx.insert(payrollFile).values({ companyId: actor.companyId, payrollMonthId: pm.id, kind, title: docTitle, fileName: k.name.slice(0, 200), storageKey: k.key, sizeBytes: k.size, contractId, uploadedByName: actor.audit.name });
    }
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "payroll.files_uploaded",
      entityType: "payroll_month",
      entityId: pm.id,
      summary: `${kind === "payslip" ? "Fluturași" : docTitle} ${monthNameRo(month)}: ${keys.length} fișiere încărcate, ${matched} potrivite, ${unmatched.length} nepotrivite`,
    });
    return { ok: true, matched, unmatched, skipped };
  });
}

async function fileRow(tx: Tx, id: string) {
  const [f] = await tx.select().from(payrollFile).where(eq(payrollFile.id, id));
  return f ?? null;
}

/** Assigns an unmatched (pending) file to a contract by hand. */
export async function assignPayrollFile(actor: PayrollActor, id: string, contractId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const f = await fileRow(tx, id);
    if (!f || f.status !== "pending") return { ok: false, message: "Fișierul nu mai poate fi modificat." };
    const [c] = await tx.select({ id: contract.id, employeeNo: contract.employeeNo }).from(contract).where(eq(contract.id, contractId));
    if (!c) return { ok: false, message: "Alegeți contractul." };
    await tx.update(payrollFile).set({ contractId: c.id }).where(eq(payrollFile.id, id));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "payroll.file_assigned", entityType: "payroll_file", entityId: id, summary: `${f.fileName} atribuit mărcii ${c.employeeNo}` });
    return { ok: true };
  });
}

export async function deletePayrollFile(actor: PayrollActor, id: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const key = await withContext({ companyId: actor.companyId }, async (tx) => {
    const f = await fileRow(tx, id);
    if (!f || f.status !== "pending") return null;
    await tx.delete(payrollFile).where(eq(payrollFile.id, id));
    await recordAudit(tx, actor.audit, { companyId: actor.companyId, action: "payroll.file_deleted", entityType: "payroll_file", entityId: id, summary: `Fișier nepublicat șters: ${f.fileName}` });
    return f.storageKey;
  });
  if (!key) return { ok: false, message: "Doar fișierele nepublicate pot fi șterse." };
  await removePrivateFile(key);
  return { ok: true };
}

/** Publishes every matched pending file of the month: it goes to the employee's folder and account. */
export async function publishPayrollFiles(actor: PayrollActor, month: string): Promise<{ ok: true; published: number; unmatched: number } | { ok: false; message: string }> {
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const pm = await monthRow(tx, month);
    if (!pm) return { ok: false, message: "Luna de salarizare nu a început." };
    const pending = await tx
      .select({ f: payrollFile, personId: contract.personId })
      .from(payrollFile)
      .leftJoin(contract, eq(contract.id, payrollFile.contractId))
      .where(and(eq(payrollFile.payrollMonthId, pm.id), eq(payrollFile.status, "pending")));
    const ready = pending.filter((p) => p.f.contractId && p.personId);
    if (!ready.length) return { ok: false, message: "Nu există fișiere potrivite de publicat." };
    await ensureDocumentCategories(tx, actor.companyId);
    const cats = await tx.select().from(documentCategory);
    const catOf = (kind: string) => (cats.find((c) => c.name === (kind === "payslip" ? "Fluturași" : "Adeverințe")) ?? cats.find((c) => c.name === "Altele") ?? cats[0]).id;
    for (const p of ready) {
      const [doc] = await tx
        .insert(employeeDocument)
        .values({ companyId: actor.companyId, personId: p.personId!, categoryId: catOf(p.f.kind), title: p.f.title, fileName: p.f.fileName, storageKey: p.f.storageKey, mimeType: "application/pdf", sizeBytes: p.f.sizeBytes, uploadedByName: `${actor.audit.name}${actor.role === "provider" ? " (furnizor payroll)" : ""}` })
        .returning({ id: employeeDocument.id });
      await tx.update(payrollFile).set({ status: "published", documentId: doc.id, publishedAt: new Date() }).where(eq(payrollFile.id, p.f.id));
    }
    await recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "payroll.files_published",
      entityType: "payroll_month",
      entityId: pm.id,
      summary: `${monthNameRo(month)}: ${ready.length} fișiere publicate în contul angajaților; ${pending.length - ready.length} nepotrivite rămân nepublicate`,
    });
    return { ok: true, published: ready.length, unmatched: pending.length - ready.length };
  });
}

/** A file of the month for preview (HR and provider). */
export async function readPayrollFile(actor: PayrollActor, id: string) {
  const f = await withContext({ companyId: actor.companyId }, (tx) => fileRow(tx, id));
  if (!f) return null;
  return { file: f, bytes: await readPrivateFile(f.storageKey) };
}

// ---------------------------------------------------------------- bank file

/** Lines for the bank file: name + IBAN from the profile, amount = rest de plată of the approved statement. */
export async function bankPayments(actor: PayrollActor, month: string) {
  hrOnly(actor);
  return withContext({ companyId: actor.companyId }, async (tx) => {
    const pm = await monthRow(tx, month);
    if (!pm || pm.status !== "approved") return null;
    const [st] = await tx.select().from(payrollStatement).where(and(eq(payrollStatement.payrollMonthId, pm.id), eq(payrollStatement.isCurrent, true)));
    if (!st) return null;
    const lines = await tx
      .select({ employeeNo: payrollStatementLine.employeeNo, payable: payrollStatementLine.payable, lastName: person.lastName, firstName: person.firstName, iban: person.iban })
      .from(payrollStatementLine)
      .innerJoin(contract, eq(contract.id, payrollStatementLine.contractId))
      .innerJoin(person, eq(person.id, contract.personId))
      .where(eq(payrollStatementLine.statementId, st.id))
      .orderBy(asc(person.lastName));
    return { pm, ...checkPayments(lines.map((l) => ({ name: fullName(l), iban: l.iban, amount: Number(l.payable ?? 0), employeeNo: l.employeeNo }))) };
  });
}

export async function bankFile(actor: PayrollActor, month: string, exporterKey: string): Promise<{ bytes: Buffer; fileName: string; mime: string } | { error: string }> {
  const exporter = bankExporter(exporterKey);
  if (!exporter) return { error: "Formatul ales nu există." };
  const pay = await bankPayments(actor, month);
  if (!pay) return { error: "Fișierul de plată se generează doar din statul aprobat de HR." };
  if (!pay.ok.length) return { error: "Nu există plăți de generat (verificați IBAN-urile din profil)." };
  const co = await withContext({ companyId: actor.companyId }, async (tx) => (await tx.select().from(company).where(eq(company.id, actor.companyId)))[0]);
  const file = exporter.build(pay.ok, { companyName: co.name, month, details: `Salariu ${monthNameRo(month)}` });
  await withContext({ companyId: actor.companyId }, (tx) =>
    recordAudit(tx, actor.audit, {
      companyId: actor.companyId,
      action: "payroll.bank_file",
      entityType: "payroll_month",
      entityId: pay.pm.id,
      summary: `Fișier de plată ${monthNameRo(month)} (${exporter.label}): ${pay.ok.length} plăți, total ${pay.total.toFixed(2)} lei; ${pay.problems.length} excluse`,
    }),
  );
  return file;
}

// ---------------------------------------------------------------- provider overview

/** For the provider's client list: the latest payroll month of each company. */
export async function latestPayrollMonths(companyIds: string[]) {
  const out = new Map<string, { month: string; status: PayrollStatus } | null>();
  for (const id of companyIds) {
    const [row] = await withContext({ companyId: id }, (tx) => tx.select().from(payrollMonth).orderBy(desc(payrollMonth.month)).limit(1));
    out.set(id, row ? { month: row.month, status: row.status as PayrollStatus } : null);
  }
  return out;
}

/** Published payslips and documents of the employee (SPEC §6.9 "Documente"). */
export async function myPayrollDocuments(companyId: string, personId: string) {
  return withContext({ companyId }, (tx) =>
    tx
      .select({ id: payrollFile.id, title: payrollFile.title, publishedAt: payrollFile.publishedAt, documentId: payrollFile.documentId, kind: payrollFile.kind })
      .from(payrollFile)
      .innerJoin(contract, eq(contract.id, payrollFile.contractId))
      .where(and(eq(contract.personId, personId), eq(payrollFile.status, "published"), isNotNull(payrollFile.documentId)))
      .orderBy(desc(payrollFile.publishedAt)),
  );
}

export { XLSX_MIME };
