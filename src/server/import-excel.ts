import "server-only";
import ExcelJS from "exceljs";
import { and, asc, eq, ne } from "drizzle-orm";
import { withContext } from "@/db/context";
import { contract, dependent, importBatch, person } from "@/db/schema";
import { diffFields, recordAudit, type AuditActor } from "@/lib/audit";
import { formatRo } from "@/lib/dates";
import { createsCycle } from "@/lib/hierarchy";
import {
  DEPENDENT_RELATIONS,
  DURATION_LABELS,
  EDUCATION_LEVELS,
  FUNCTION_TYPE_LABELS,
  fullName,
  ID_DOC_TYPES,
  MARITAL_STATUSES,
  NORM_LABELS,
  WORK_MODE_LABELS,
} from "@/lib/personnel-labels";
import { normaliseCnp } from "@/lib/validation/cnp";
import { getLookups, insertContractRow, type Lookups } from "./personnel";
import { contractInput, dependentInput, FIXED_TERM_REASONS, personInput } from "./personnel-input";
import type { ContractInput } from "./personnel-input";
import { probationRule } from "@/lib/probation";

// Excel import with a check step (SPEC §6.1): the file is read and validated,
// HR sees what would be created, changed or rejected, and only after
// confirmation is everything saved in one transaction (all or nothing).
// The same layout is used for the export.

type Col = { key: string; header: string; width?: number; list?: string; date?: boolean };

const PERSON_COLS: Col[] = [
  { key: "cnp", header: "CNP", width: 16 },
  { key: "foreignKey", header: "Marcă (doar străini fără CNP)", width: 14 },
  { key: "lastName", header: "Nume", width: 16 },
  { key: "firstName", header: "Prenume", width: 16 },
  { key: "citizenship", header: "Cetățenie", width: 12 },
  { key: "birthDate", header: "Data nașterii (doar fără CNP)", date: true },
  { key: "gender", header: "Gen M/F (doar fără CNP)", list: "gender" },
  { key: "idDocType", header: "Tip act identitate", list: "idDocType", width: 22 },
  { key: "idSeries", header: "Serie act" },
  { key: "idNumber", header: "Număr act" },
  { key: "idIssuer", header: "Emitent act" },
  { key: "idIssuedOn", header: "Data emiterii", date: true },
  { key: "idExpiresOn", header: "Data expirării", date: true },
  { key: "domicileAddress", header: "Domiciliu", width: 30 },
  { key: "residenceAddress", header: "Adresă de reședință", width: 30 },
  { key: "personalEmail", header: "Email personal", width: 22 },
  { key: "personalPhone", header: "Telefon personal" },
  { key: "workEmail", header: "Email serviciu", width: 22 },
  { key: "workPhone", header: "Telefon serviciu" },
  { key: "emergencyContactName", header: "Contact urgență – nume" },
  { key: "emergencyContactPhone", header: "Contact urgență – telefon" },
  { key: "educationLevel", header: "Studii – nivel", list: "education" },
  { key: "educationInstitution", header: "Studii – instituție" },
  { key: "educationSpecialization", header: "Studii – specializare" },
  { key: "maritalStatus", header: "Stare civilă", list: "marital" },
  { key: "iban", header: "IBAN", width: 28 },
  { key: "bankName", header: "Banca" },
  { key: "residencePermitNo", header: "Permis de ședere – număr" },
  { key: "residencePermitExpiresOn", header: "Permis de ședere – expiră", date: true },
  { key: "workPermitNo", header: "Aviz/permis de muncă – număr" },
  { key: "workPermitIssuedOn", header: "Aviz/permis de muncă – emis", date: true },
  { key: "workPermitExpiresOn", header: "Aviz/permis de muncă – expiră", date: true },
];

const CONTRACT_COLS: Col[] = [
  { key: "cnp", header: "CNP angajat", width: 16 },
  { key: "employeeNo", header: "Marcă", width: 10 },
  { key: "number", header: "Nr. contract" },
  { key: "signedOn", header: "Data contract", date: true },
  { key: "startDate", header: "Data început", date: true },
  { key: "durationType", header: "Durată", list: "duration" },
  { key: "endDate", header: "Data final (determinată)", date: true },
  { key: "fixedTermReason", header: "Temei durată determinată", list: "fixedReason", width: 30 },
  { key: "jobTitle", header: "Funcție", width: 22 },
  { key: "corCode", header: "Cod COR" },
  { key: "functionType", header: "Tip funcție", list: "functionType" },
  { key: "normType", header: "Normă", list: "norm" },
  { key: "hoursPerDay", header: "Ore/zi (normă parțială)" },
  { key: "workSchedule", header: "Program de lucru", list: "schedule", width: 20 },
  { key: "workPoint", header: "Punct de lucru", list: "workPoint", width: 20 },
  { key: "workMode", header: "Mod de lucru", list: "workMode" },
  { key: "department", header: "Departament", list: "department", width: 20 },
  { key: "team", header: "Echipă", list: "team", width: 18 },
  { key: "costCenter", header: "Centru de cost (cod)", list: "costCenter" },
  { key: "manager", header: "Manager (marcă sau CNP)", width: 16 },
  { key: "baseSalary", header: "Salariu de bază brut" },
  { key: "annualLeaveDays", header: "Zile CO / an" },
  { key: "noticeResignationDays", header: "Preaviz demisie (zile lucr.)" },
  { key: "noticeDismissalDays", header: "Preaviz concediere (zile lucr.)" },
  { key: "probationDays", header: "Zile probă (gol = maximul legal)" },
  { key: "mealTicketValue", header: "Valoare tichet de masă" },
];

const DEPENDENT_COLS: Col[] = [
  { key: "employee", header: "CNP sau marcă angajat", width: 18 },
  { key: "name", header: "Nume și prenume", width: 24 },
  { key: "cnp", header: "CNP persoană în întreținere", width: 18 },
  { key: "relation", header: "Relație", list: "relation" },
  { key: "fromDate", header: "De la", date: true },
  { key: "toDate", header: "Până la", date: true },
];

const SHEETS = { persons: "Angajați", contracts: "Contracte", dependents: "Persoane în întreținere" } as const;
export const EXAMPLE_MARK = "EXEMPLU";

const reverse = (labels: Record<string, string>) => Object.fromEntries(Object.entries(labels).map(([k, v]) => [v.toLowerCase(), k]));

function lists(l: Lookups): Record<string, string[]> {
  return {
    gender: ["M", "F"],
    idDocType: ID_DOC_TYPES,
    education: EDUCATION_LEVELS,
    marital: MARITAL_STATUSES,
    duration: Object.values(DURATION_LABELS),
    fixedReason: FIXED_TERM_REASONS,
    functionType: Object.values(FUNCTION_TYPE_LABELS),
    norm: Object.values(NORM_LABELS),
    workMode: Object.values(WORK_MODE_LABELS),
    schedule: l.schedules.filter((s) => s.isActive).map((s) => s.name),
    workPoint: l.workPoints.filter((w) => w.isActive).map((w) => w.name),
    department: l.departments.filter((d) => d.isActive).map((d) => d.name),
    team: [...new Set(l.teams.filter((t) => t.isActive).map((t) => t.name))],
    costCenter: l.costCenters.filter((c) => c.isActive).map((c) => c.code),
    relation: DEPENDENT_RELATIONS,
  };
}

// ------------------------------------------------------------------ template / export

function addSheet(wb: ExcelJS.Workbook, name: string, cols: Col[], listRefs: Record<string, string>, rows: Record<string, unknown>[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 14 }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };
  for (const r of rows) ws.addRow(r);
  const last = Math.max(rows.length + 1, 300);
  cols.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    if (c.date) col.numFmt = "dd.mm.yyyy";
    if (c.list && listRefs[c.list]) {
      for (let r = 2; r <= last; r++) {
        ws.getCell(r, i + 1).dataValidation = { type: "list", allowBlank: true, formulae: [listRefs[c.list]], showErrorMessage: true, error: "Alegeți o valoare din listă." };
      }
    }
    if (!c.date) col.numFmt = "@"; // keep CNP, IBAN, codes as text
  });
  return ws;
}

const toExcelDate = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`) : null);

export async function buildWorkbook(companyId: string, opts: { withData: boolean }) {
  const l = await getLookups(companyId);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Platforma HCM";
  const intro = wb.addWorksheet("Instrucțiuni");
  intro.getColumn(1).width = 110;
  [
    "Fișier de import angajați – Platforma HCM",
    "",
    "• Foile Angajați, Contracte și Persoane în întreținere sunt legate prin CNP (sau prin marcă, pentru străinii fără CNP).",
    "• Datele se scriu în formatul zz.ll.aaaa. Coloanele cu listă derulantă acceptă doar valorile din listă.",
    `• Rândurile care au „${EXAMPLE_MARK}” în coloana Nume / Nr. contract / Nume și prenume sunt exemple și nu se importă.`,
    "• Managerul se indică prin marca sau CNP-ul lui (poate fi și un angajat din același fișier).",
    "• O persoană cu două contracte (cumul) are un rând în Angajați și două rânduri în Contracte.",
    "• Dacă CNP-ul sau marca există deja în platformă, datele se actualizează; la verificare vedeți exact ce s-ar suprascrie.",
    "• Modificările cu dată de aplicare, suspendările, încetările și concediile se vor importa în etapele următoare.",
  ].forEach((t, i) => {
    intro.getCell(i + 1, 1).value = t;
    if (i === 0) intro.getCell(1, 1).font = { bold: true, size: 14 };
  });

  // Value lists on a hidden sheet.
  const listSheet = wb.addWorksheet("Liste", { state: "hidden" });
  const refs: Record<string, string> = {};
  Object.entries(lists(l)).forEach(([key, values], i) => {
    const col = i + 1;
    listSheet.getCell(1, col).value = key;
    values.forEach((v, j) => (listSheet.getCell(j + 2, col).value = v));
    const letter = listSheet.getColumn(col).letter;
    if (values.length) refs[key] = `Liste!$${letter}$2:$${letter}$${values.length + 1}`;
  });

  let personRows: Record<string, unknown>[] = [];
  let contractRows: Record<string, unknown>[] = [];
  let dependentRows: Record<string, unknown>[] = [];
  if (opts.withData) {
    ({ personRows, contractRows, dependentRows } = await exportRows(companyId, l));
  } else {
    personRows = [{ cnp: "1850315400017", lastName: EXAMPLE_MARK, firstName: "Ion", citizenship: "română", idDocType: ID_DOC_TYPES[0], idSeries: "RX", idNumber: "123456", domicileAddress: "București, Str. Exemplu nr. 1" }];
    contractRows = [
      { cnp: "1850315400017", employeeNo: "999", number: EXAMPLE_MARK, signedOn: toExcelDate("2027-01-04"), startDate: toExcelDate("2027-01-04"), durationType: DURATION_LABELS.indefinite, jobTitle: "Operator", corCode: "432102", functionType: FUNCTION_TYPE_LABELS.execution, normType: NORM_LABELS.full, workMode: WORK_MODE_LABELS.office, baseSalary: 5000, annualLeaveDays: 21 },
    ];
    dependentRows = [{ employee: "1850315400017", name: EXAMPLE_MARK, relation: "Copil", fromDate: toExcelDate("2027-01-01") }];
  }
  addSheet(wb, SHEETS.persons, PERSON_COLS, refs, personRows);
  addSheet(wb, SHEETS.contracts, CONTRACT_COLS, refs, contractRows);
  addSheet(wb, SHEETS.dependents, DEPENDENT_COLS, refs, dependentRows);
  if (!opts.withData) for (const name of Object.values(SHEETS)) wb.getWorksheet(name)!.getRow(2).font = { italic: true, color: { argb: "FF888888" } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function exportRows(companyId: string, l: Lookups) {
  return withContext({ companyId }, async (tx) => {
    const persons = await tx.select().from(person).orderBy(asc(person.lastName), asc(person.firstName));
    const contracts = await tx.select().from(contract).orderBy(asc(contract.startDate));
    const deps = await tx.select().from(dependent);
    const byId = new Map(persons.map((p) => [p.id, p]));
    const firstMarca = new Map<string, string>();
    for (const c of contracts) if (!firstMarca.has(c.personId)) firstMarca.set(c.personId, c.employeeNo);
    const personRef = (id: string) => byId.get(id)?.cnp ?? firstMarca.get(id) ?? "";
    const name = <T extends { id: string }>(list: T[], id: string | null, f: (x: T) => string) => (id ? (list.find((x) => x.id === id) ? f(list.find((x) => x.id === id)!) : "") : "");
    const dateCols = (cols: Col[], row: Record<string, unknown>) => {
      for (const c of cols) if (c.date) row[c.key] = toExcelDate(row[c.key] as string | null);
      return row;
    };
    return {
      personRows: persons.map((p) => dateCols(PERSON_COLS, { ...p, foreignKey: p.cnp ? "" : (firstMarca.get(p.id) ?? "") })),
      contractRows: contracts.map((c) =>
        dateCols(CONTRACT_COLS, {
          ...c,
          cnp: byId.get(c.personId)?.cnp ?? "",
          durationType: DURATION_LABELS[c.durationType],
          functionType: FUNCTION_TYPE_LABELS[c.functionType],
          normType: NORM_LABELS[c.normType],
          workMode: WORK_MODE_LABELS[c.workMode],
          workSchedule: name(l.schedules, c.workScheduleId, (s) => s.name),
          workPoint: name(l.workPoints, c.workPointId, (w) => w.name),
          department: name(l.departments, c.departmentId, (d) => d.name),
          team: name(l.teams, c.teamId, (t) => t.name),
          costCenter: name(l.costCenters, c.costCenterId, (x) => x.code),
          manager: c.managerPersonId ? personRef(c.managerPersonId) : "",
          baseSalary: Number(c.baseSalary),
          mealTicketValue: c.mealTicketValue ? Number(c.mealTicketValue) : null,
        }),
      ),
      dependentRows: deps.map((d) => dateCols(DEPENDENT_COLS, { ...d, employee: personRef(d.personId) })),
    };
  });
}

// ------------------------------------------------------------------ reading

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text.trim();
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((t) => t.text).join("").trim();
    return "";
  }
  return String(v).trim();
}

/** "15.03.2027", "15/03/2027", "2027-03-15" or an Excel date → "2027-03-15". */
export function normaliseDateText(s: string): string {
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return s.slice(0, 10);
}

function readSheet(wb: ExcelJS.Workbook, name: string, cols: Col[]) {
  const ws = wb.getWorksheet(name);
  if (!ws) return { missing: true, rows: [] as { row: number; values: Record<string, string> }[] };
  const header = (ws.getRow(1).values as ExcelJS.CellValue[]).map((v) => cellText(v));
  const index = new Map(cols.map((c) => [c.key, header.indexOf(c.header)]));
  const rows: { row: number; values: Record<string, string> }[] = [];
  ws.eachRow((r, rowNumber) => {
    if (rowNumber === 1) return;
    const values: Record<string, string> = {};
    for (const c of cols) {
      const i = index.get(c.key)!;
      if (i < 1) continue;
      const t = cellText(r.getCell(i).value);
      values[c.key] = c.date && t ? normaliseDateText(t) : t;
    }
    if (Object.values(values).every((v) => !v)) return;
    if (Object.values(values).some((v) => v === EXAMPLE_MARK)) return;
    rows.push({ row: rowNumber, values });
  });
  return { missing: false, rows };
}

// ------------------------------------------------------------------ check

export type ImportIssue = { sheet: string; row: number; message: string };
export type ImportPlan = {
  persons: { key: string; row: number; existingId: string | null; name: string; data: Record<string, unknown>; overwrites: string[] }[];
  contracts: { personKey: string; row: number; existingId: string | null; employeeNo: string; data: Record<string, unknown>; managerKey: string | null; overwrites: string[] }[];
  dependents: { personKey: string; row: number; data: Record<string, unknown> }[];
};
export type ImportCheck = { batchId: string | null; errors: ImportIssue[]; plan: ImportPlan; summary: { personsNew: number; personsUpdated: number; contractsNew: number; contractsUpdated: number; dependents: number } };

const PERSON_LABEL = Object.fromEntries(PERSON_COLS.map((c) => [c.key, c.header]));
const CONTRACT_LABEL = Object.fromEntries(CONTRACT_COLS.map((c) => [c.key, c.header]));

export async function checkImport(actor: AuditActor, companyId: string, fileName: string, bytes: ArrayBuffer): Promise<ImportCheck> {
  const wb = new ExcelJS.Workbook();
  const errors: ImportIssue[] = [];
  const plan: ImportPlan = { persons: [], contracts: [], dependents: [] };
  const empty: ImportCheck = { batchId: null, errors, plan, summary: { personsNew: 0, personsUpdated: 0, contractsNew: 0, contractsUpdated: 0, dependents: 0 } };
  try {
    await wb.xlsx.load(bytes);
  } catch {
    errors.push({ sheet: "—", row: 0, message: "Fișierul nu poate fi citit. Folosiți modelul descărcat din platformă (.xlsx)." });
    return empty;
  }
  const personsSheet = readSheet(wb, SHEETS.persons, PERSON_COLS);
  const contractsSheet = readSheet(wb, SHEETS.contracts, CONTRACT_COLS);
  const depsSheet = readSheet(wb, SHEETS.dependents, DEPENDENT_COLS);
  for (const [name, s] of [[SHEETS.persons, personsSheet], [SHEETS.contracts, contractsSheet]] as const) {
    if (s.missing) errors.push({ sheet: name, row: 0, message: `Lipsește foaia „${name}”.` });
  }
  if (errors.length) return empty;

  const l = await getLookups(companyId);
  const db = await withContext({ companyId }, async (tx) => ({
    persons: await tx.select().from(person),
    contracts: await tx.select().from(contract),
  }));
  const dbPersonByCnp = new Map(db.persons.filter((p) => p.cnp).map((p) => [p.cnp!, p]));
  const dbContractByMarca = new Map(db.contracts.map((c) => [c.employeeNo, c]));

  // ---- persons: key = CNP, or "M:<marca>" for foreigners without CNP
  const fileKeys = new Set<string>();
  for (const { row, values } of personsSheet.rows) {
    const issue = (message: string) => errors.push({ sheet: SHEETS.persons, row, message });
    const cnp = values.cnp ? normaliseCnp(values.cnp) : "";
    const key = cnp || (values.foreignKey ? `M:${values.foreignKey}` : "");
    if (!key) {
      issue("Lipsește CNP-ul (sau marca, pentru străinii fără CNP).");
      continue;
    }
    if (fileKeys.has(key)) {
      issue(`Persoana ${cnp || values.foreignKey} apare de două ori.`);
      continue;
    }
    fileKeys.add(key);
    const parsed = personInput.safeParse({ ...values, cnp });
    if (!parsed.success) {
      for (const i of parsed.error.issues) issue(`${PERSON_LABEL[String(i.path[0])] ?? i.path[0]}: ${i.message}`);
      continue;
    }
    const existing = cnp ? dbPersonByCnp.get(cnp) : db.persons.find((p) => !p.cnp && db.contracts.some((c) => c.personId === p.id && c.employeeNo === values.foreignKey));
    const data = parsed.data as Record<string, unknown>;
    const overwrites = existing
      ? Object.entries(diffFields(existing as Record<string, unknown>, data, Object.keys(data))).map(
          ([k, v]) => `${PERSON_LABEL[k] ?? k}: ${v.old ?? "—"} → ${v.new ?? "—"}`,
        )
      : [];
    plan.persons.push({ key, row, existingId: existing?.id ?? null, name: fullName(parsed.data), data, overwrites });
  }

  // person reference from a contract / dependent row: CNP or marca
  const contractMarcaToKey = new Map<string, string>();
  for (const { values } of contractsSheet.rows) {
    const cnp = values.cnp ? normaliseCnp(values.cnp) : "";
    if (values.employeeNo) contractMarcaToKey.set(values.employeeNo, cnp || `M:${values.employeeNo}`);
  }
  const resolvePerson = (ref: string): string | null => {
    const r = normaliseCnp(ref);
    if (!r) return null;
    if (fileKeys.has(r) || dbPersonByCnp.has(r)) return r;
    if (fileKeys.has(`M:${r}`)) return `M:${r}`;
    const fromFile = contractMarcaToKey.get(r);
    if (fromFile && (fileKeys.has(fromFile) || dbPersonByCnp.has(fromFile))) return fromFile;
    const c = dbContractByMarca.get(r);
    if (c) return `ID:${c.personId}`;
    return null;
  };
  const keyToDbId = (key: string) => (key.startsWith("ID:") ? key.slice(3) : (dbPersonByCnp.get(key)?.id ?? plan.persons.find((p) => p.key === key)?.existingId ?? null));

  // ---- contracts
  const reverseLists = {
    durationType: reverse(DURATION_LABELS),
    functionType: reverse(FUNCTION_TYPE_LABELS),
    normType: { ...reverse(NORM_LABELS), "întreagă": "full", "parțială": "part" },
    workMode: reverse(WORK_MODE_LABELS),
  };
  const byName = <T extends { id: string; name: string }>(list: T[], value: string) => list.find((x) => x.name.toLowerCase() === value.toLowerCase());
  const seenMarca = new Set<string>();
  for (const { row, values } of contractsSheet.rows) {
    const issue = (message: string) => errors.push({ sheet: SHEETS.contracts, row, message });
    const cnp = values.cnp ? normaliseCnp(values.cnp) : "";
    const personKey = cnp ? (fileKeys.has(cnp) || dbPersonByCnp.has(cnp) ? cnp : null) : fileKeys.has(`M:${values.employeeNo}`) ? `M:${values.employeeNo}` : null;
    if (!personKey) {
      issue(cnp ? `Persoana cu CNP ${cnp} nu există nici în foaia Angajați, nici în platformă.` : "Lipsește CNP-ul angajatului (sau rândul din Angajați pentru străinul cu această marcă).");
      continue;
    }
    if (!values.employeeNo) {
      issue("Lipsește marca.");
      continue;
    }
    if (seenMarca.has(values.employeeNo)) {
      issue(`Marca ${values.employeeNo} apare de două ori.`);
      continue;
    }
    seenMarca.add(values.employeeNo);
    const mapped: Record<string, unknown> = { ...values };
    for (const [field, map] of Object.entries(reverseLists)) {
      const v = values[field];
      if (v) {
        const code = (map as Record<string, string>)[v.toLowerCase()];
        if (!code) issue(`${CONTRACT_LABEL[field]}: valoarea „${v}” nu este în listă.`);
        mapped[field] = code ?? "";
      }
    }
    const ref = <T extends { id: string; name: string }>(field: string, list: T[], label: string) => {
      const v = values[field];
      if (!v) return undefined;
      const found = byName(list, v);
      if (!found) issue(`${label} inexistent: „${v}”.`);
      return found?.id;
    };
    mapped.workScheduleId = ref("workSchedule", l.schedules, "Program de lucru");
    mapped.workPointId = ref("workPoint", l.workPoints, "Punct de lucru");
    mapped.departmentId = ref("department", l.departments, "Departament");
    if (values.team) {
      const t = l.teams.find((x) => x.name.toLowerCase() === values.team.toLowerCase() && (!mapped.departmentId || x.departmentId === mapped.departmentId));
      if (!t) issue(`Echipă inexistentă în departamentul ales: „${values.team}”.`);
      mapped.teamId = t?.id;
    }
    if (values.costCenter) {
      const cc = l.costCenters.find((x) => x.code.toLowerCase() === values.costCenter.toLowerCase());
      if (!cc) issue(`Centru de cost inexistent: „${values.costCenter}”.`);
      mapped.costCenterId = cc?.id;
    }
    let managerKey: string | null = null;
    if (values.manager) {
      managerKey = resolvePerson(values.manager);
      if (!managerKey) issue(`Manager inexistent: „${values.manager}” (nu există această marcă sau acest CNP).`);
    }
    const parsed = contractInput.safeParse(mapped);
    if (!parsed.success) {
      for (const i of parsed.error.issues) issue(`${CONTRACT_LABEL[String(i.path[0])] ?? i.path[0]}: ${i.message}`);
      continue;
    }
    const rule = probationRule(parsed.data);
    if (parsed.data.probationDays !== undefined && parsed.data.probationDays > rule.maxDays) {
      issue(`Zile probă: depășește maximul legal. ${rule.label}`);
      continue;
    }
    const existing = dbContractByMarca.get(values.employeeNo);
    if (existing) {
      const ownerId = keyToDbId(personKey);
      if (ownerId && existing.personId !== ownerId) {
        issue(`Marca ${values.employeeNo} aparține deja altei persoane din platformă.`);
        continue;
      }
    }
    const data = parsed.data as Record<string, unknown>;
    const compare = { ...data };
    delete compare.probationDays;
    const overwrites = existing
      ? Object.entries(diffFields(existing as Record<string, unknown>, compare, Object.keys(compare)))
          .filter(([k, v]) => !(k === "baseSalary" || k === "mealTicketValue") || Number(v.old) !== Number(v.new))
          .map(([k, v]) => `${CONTRACT_LABEL[k] ?? k}: ${v.old ?? "—"} → ${v.new ?? "—"}`)
      : [];
    plan.contracts.push({ personKey, row, existingId: existing?.id ?? null, employeeNo: values.employeeNo, data, managerKey, overwrites });
  }

  // ---- reporting-line cycles (database + file together)
  const pid = (key: string) => keyToDbId(key) ?? `NEW:${key}`;
  const edges = db.contracts
    .filter((c) => c.status !== "terminated" && !plan.contracts.some((p) => p.existingId === c.id))
    .map((c) => ({ personId: c.personId, managerPersonId: c.managerPersonId }));
  for (const c of plan.contracts) {
    const personId = pid(c.personKey);
    const managerId = c.managerKey ? pid(c.managerKey) : null;
    if (managerId && createsCycle(edges, personId, managerId)) {
      errors.push({ sheet: SHEETS.contracts, row: c.row, message: `Managerul ales ar crea un cerc în ierarhie (marca ${c.employeeNo}).` });
    } else edges.push({ personId, managerPersonId: managerId });
  }

  // ---- dependents
  for (const { row, values } of depsSheet.rows) {
    const issue = (message: string) => errors.push({ sheet: SHEETS.dependents, row, message });
    const personKey = values.employee ? resolvePerson(values.employee) : null;
    if (!personKey) {
      issue(`Angajat inexistent: „${values.employee || "—"}”.`);
      continue;
    }
    const parsed = dependentInput.safeParse(values);
    if (!parsed.success) {
      for (const i of parsed.error.issues) issue(i.message);
      continue;
    }
    plan.dependents.push({ personKey, row, data: parsed.data });
  }

  const summary = {
    personsNew: plan.persons.filter((p) => !p.existingId).length,
    personsUpdated: plan.persons.filter((p) => p.existingId && p.overwrites.length).length,
    contractsNew: plan.contracts.filter((c) => !c.existingId).length,
    contractsUpdated: plan.contracts.filter((c) => c.existingId && c.overwrites.length).length,
    dependents: plan.dependents.length,
  };
  if (errors.length) return { ...empty, summary, plan };
  const [batch] = await withContext({ companyId }, (tx) =>
    tx.insert(importBatch).values({ companyId, fileName, payload: plan, createdByUserId: actor.userId }).returning({ id: importBatch.id }),
  );
  return { batchId: batch.id, errors, plan, summary };
}

// ------------------------------------------------------------------ apply

export async function applyImport(actor: AuditActor, companyId: string, batchId: string): Promise<{ ok: true; summary: string } | { ok: false; message: string }> {
  return withContext({ companyId }, async (tx) => {
    const [batch] = await tx.select().from(importBatch).where(and(eq(importBatch.id, batchId), eq(importBatch.createdByUserId, actor.userId)));
    if (!batch || batch.status !== "checked") return { ok: false as const, message: "Importul nu mai este disponibil. Încărcați din nou fișierul." };
    if (Date.now() - batch.createdAt.getTime() > 60 * 60 * 1000) return { ok: false as const, message: "Verificarea a expirat (o oră). Încărcați din nou fișierul." };
    const plan = batch.payload as ImportPlan;
    const keyToId = new Map<string, string>();
    for (const p of plan.persons) {
      if (p.existingId) {
        if (p.overwrites.length) {
          await tx.update(person).set({ ...(p.data as object), updatedAt: new Date() }).where(eq(person.id, p.existingId));
          await recordAudit(tx, actor, { companyId, action: "person.updated", entityType: "person", entityId: p.existingId, summary: `${p.name} (import Excel)` });
        }
        keyToId.set(p.key, p.existingId);
      } else {
        const [row] = await tx.insert(person).values({ ...(p.data as object), companyId } as typeof person.$inferInsert).returning({ id: person.id });
        await recordAudit(tx, actor, { companyId, action: "person.created", entityType: "person", entityId: row.id, summary: `${p.name} (import Excel)` });
        keyToId.set(p.key, row.id);
      }
    }
    const resolve = async (key: string) => {
      if (keyToId.has(key)) return keyToId.get(key)!;
      if (key.startsWith("ID:")) return key.slice(3);
      const [p] = await tx.select({ id: person.id }).from(person).where(eq(person.cnp, key));
      if (!p) throw new Error(`Person ${key} not found`);
      keyToId.set(key, p.id);
      return p.id;
    };
    for (const c of plan.contracts) {
      const personId = await resolve(c.personKey);
      const managerPersonId = c.managerKey ? await resolve(c.managerKey) : null;
      const data = { ...c.data, managerPersonId };
      if (c.existingId) {
        if (c.overwrites.length || managerPersonId !== null) {
          const rest = { ...(data as Record<string, unknown>) };
          delete rest.probationDays;
          await tx
            .update(contract)
            .set({ ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v ?? null])), updatedAt: new Date() })
            .where(and(eq(contract.id, c.existingId), ne(contract.status, "terminated")));
          await recordAudit(tx, actor, { companyId, action: "contract.corrected", entityType: "contract", entityId: c.existingId, summary: `Marca ${c.employeeNo} (import Excel): ${c.overwrites.join("; ")}` });
        }
      } else {
        const id = await insertContractRow(tx, companyId, personId, data as ContractInput & { managerPersonId: string | null });
        await recordAudit(tx, actor, { companyId, action: "contract.created", entityType: "contract", entityId: id, summary: `Marca ${c.employeeNo} (import Excel)` });
      }
    }
    for (const d of plan.dependents) {
      const personId = await resolve(d.personKey);
      const data = d.data as { name: string; cnp?: string; relation: string; fromDate: string; toDate?: string };
      const dup = await tx
        .select({ id: dependent.id })
        .from(dependent)
        .where(and(eq(dependent.personId, personId), eq(dependent.name, data.name), eq(dependent.fromDate, data.fromDate)));
      if (dup.length) continue;
      await tx.insert(dependent).values({ companyId, personId, name: data.name, cnp: data.cnp ?? null, relation: data.relation, fromDate: data.fromDate, toDate: data.toDate ?? null });
    }
    await tx.update(importBatch).set({ status: "applied", appliedAt: new Date() }).where(eq(importBatch.id, batchId));
    const summary = `${plan.persons.length} persoane, ${plan.contracts.length} contracte, ${plan.dependents.length} persoane în întreținere`;
    await recordAudit(tx, actor, { companyId, action: "import.applied", entityType: "import_batch", entityId: batchId, summary: `${batch.fileName}: ${summary}` });
    return { ok: true as const, summary };
  });
}

export async function discardImport(actor: AuditActor, companyId: string, batchId: string) {
  await withContext({ companyId }, (tx) =>
    tx.update(importBatch).set({ status: "discarded" }).where(and(eq(importBatch.id, batchId), eq(importBatch.createdByUserId, actor.userId), eq(importBatch.status, "checked"))),
  );
}

export const exportFileName = (prefix: string) => `${prefix}-${formatRo(new Date().toISOString().slice(0, 10)).replaceAll(".", "-")}.xlsx`;
