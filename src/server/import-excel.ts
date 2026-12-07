import "server-only";
import ExcelJS from "exceljs";
import { and, asc, eq, ne } from "drizzle-orm";
import { withContext, type Tx } from "@/db/context";
import { contract, dependent, importBatch, person } from "@/db/schema";
import { diffFields, recordAudit, type AuditActor } from "@/lib/audit";
import { formatRo } from "@/lib/dates";
import {
  lastWorkedDay,
  leaveEarned,
  SUSPENSION_REASONS,
  TERMINATION_BASES,
  TERMINATION_CATEGORY_LABELS,
} from "@/lib/employment-events";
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
  CONTRACT_FIELD_KEYS,
  CONTRACT_FIELDS,
} from "@/lib/personnel-labels";
import { normaliseCnp } from "@/lib/validation/cnp";
import {
  changeContractIn,
  getLookups,
  InputError,
  insertContractRow,
  todayIso,
  type FieldErrors,
  type Lookups,
} from "./personnel";
import {
  endSuspensionIn,
  parseSuspension,
  parseTermination,
  suspendIn,
  terminateIn,
} from "./employment-events";
import {
  contractChangeInput,
  contractInput,
  dependentInput,
  FIXED_TERM_REASONS,
  personInput,
} from "./personnel-input";
import type { ContractInput } from "./personnel-input";
import { probationRule } from "@/lib/probation";

// Excel import with a check step (SPEC §6.1): the file is read and validated,
// HR sees what would be created, changed or rejected, and only after
// confirmation is everything saved in one transaction (all or nothing).
// The same layout is used for the export.

type Col = {
  key: string;
  header: string;
  width?: number;
  list?: string;
  date?: boolean;
};

const PERSON_COLS: Col[] = [
  { key: "cnp", header: "CNP", width: 16 },
  { key: "foreignKey", header: "Marcă (doar străini fără CNP)", width: 14 },
  { key: "lastName", header: "Nume", width: 16 },
  { key: "firstName", header: "Prenume", width: 16 },
  { key: "citizenship", header: "Cetățenie", width: 12 },
  { key: "birthDate", header: "Data nașterii (doar fără CNP)", date: true },
  { key: "gender", header: "Gen M/F (doar fără CNP)", list: "gender" },
  {
    key: "idDocType",
    header: "Tip act identitate",
    list: "idDocType",
    width: 22,
  },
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
  {
    key: "residencePermitExpiresOn",
    header: "Permis de ședere – expiră",
    date: true,
  },
  { key: "workPermitNo", header: "Aviz/permis de muncă – număr" },
  {
    key: "workPermitIssuedOn",
    header: "Aviz/permis de muncă – emis",
    date: true,
  },
  {
    key: "workPermitExpiresOn",
    header: "Aviz/permis de muncă – expiră",
    date: true,
  },
];

const CONTRACT_COLS: Col[] = [
  { key: "cnp", header: "CNP angajat", width: 16 },
  { key: "employeeNo", header: "Marcă", width: 10 },
  { key: "number", header: "Nr. contract" },
  { key: "signedOn", header: "Data contract", date: true },
  { key: "startDate", header: "Data început", date: true },
  { key: "durationType", header: "Durată", list: "duration" },
  { key: "endDate", header: "Data final (determinată)", date: true },
  {
    key: "fixedTermReason",
    header: "Temei durată determinată",
    list: "fixedReason",
    width: 30,
  },
  { key: "jobTitle", header: "Funcție", width: 22 },
  { key: "corCode", header: "Cod COR" },
  { key: "functionType", header: "Tip funcție", list: "functionType" },
  { key: "normType", header: "Normă", list: "norm" },
  { key: "hoursPerDay", header: "Ore/zi (normă parțială)" },
  {
    key: "workSchedule",
    header: "Program de lucru",
    list: "schedule",
    width: 20,
  },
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

// Dated events of existing contracts (or of contracts created in the same file), by marcă.
const CHANGEABLE = new Set<string>([
  "durationType",
  "endDate",
  "fixedTermReason",
  "jobTitle",
  "corCode",
  "functionType",
  "normType",
  "hoursPerDay",
  "workSchedule",
  "workPoint",
  "workMode",
  "department",
  "team",
  "costCenter",
  "manager",
  "baseSalary",
  "annualLeaveDays",
  "noticeResignationDays",
  "noticeDismissalDays",
  "mealTicketValue",
]);
const CHANGE_COLS: Col[] = [
  { key: "employeeNo", header: "Marcă", width: 10 },
  { key: "effectiveDate", header: "Data aplicării", date: true },
  { key: "reason", header: "Motiv / observații", width: 26 },
  ...CONTRACT_COLS.filter((c) => CHANGEABLE.has(c.key)),
];

const SUSPENSION_COLS: Col[] = [
  { key: "employeeNo", header: "Marcă", width: 10 },
  { key: "reason", header: "Temei suspendare", list: "suspension", width: 34 },
  { key: "startDate", header: "Data început", date: true },
  { key: "plannedEndDate", header: "Data sfârșit estimată", date: true },
  { key: "resumedOn", header: "Data reluării activității", date: true },
  { key: "requestNo", header: "Nr. cerere" },
  { key: "requestDate", header: "Data cererii", date: true },
  { key: "title", header: "Motiv (doar la Alt temei)", width: 26 },
  { key: "article", header: "Articol (doar la Alt temei)" },
  { key: "legalBasis", header: "Temei legal (doar la Alt temei)", width: 26 },
  { key: "note", header: "Observații", width: 22 },
];

const TERMINATION_COLS: Col[] = [
  { key: "employeeNo", header: "Marcă", width: 10 },
  { key: "basis", header: "Temei încetare", list: "termination", width: 34 },
  { key: "terminationDate", header: "Data încetării", date: true },
  { key: "requestNo", header: "Nr. cerere" },
  { key: "requestDate", header: "Data cererii", date: true },
  { key: "legalBasis", header: "Temei legal (doar la Alt temei)", width: 26 },
  {
    key: "category",
    header: "Categorie (doar la Alt temei)",
    list: "terminationCategory",
  },
  { key: "leaveDue", header: "CO cuvenit (gol = calculat)" },
  { key: "leaveTaken", header: "CO efectuat" },
  { key: "leaveToCompensate", header: "CO de compensat (gol = diferența)" },
  { key: "unpaidLeaveDays", header: "Concediu fără plată (zile)" },
  { key: "unexcusedAbsenceDays", header: "Absențe nemotivate (zile)" },
  { key: "sickLeaveDays", header: "Concediu medical (zile)" },
  { key: "note", header: "Observații", width: 22 },
];

const SHEETS = {
  persons: "Angajați",
  contracts: "Contracte",
  dependents: "Persoane în întreținere",
  changes: "Modificări",
  suspensions: "Suspendări",
  terminations: "Încetări",
} as const;
export const EXAMPLE_MARK = "EXEMPLU";

const reverse = (labels: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(labels).map(([k, v]) => [v.toLowerCase(), k]),
  );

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
    suspension: SUSPENSION_REASONS.map((r) => r.label),
    termination: TERMINATION_BASES.map((b) => b.label),
    terminationCategory: Object.values(TERMINATION_CATEGORY_LABELS),
  };
}

// ------------------------------------------------------------------ template / export

function addSheet(
  wb: ExcelJS.Workbook,
  name: string,
  cols: Col[],
  listRefs: Record<string, string>,
  rows: Record<string, unknown>[],
) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = cols.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width ?? 14,
  }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE8EEF7" },
  };
  for (const r of rows) ws.addRow(r);
  const last = Math.max(rows.length + 1, 300);
  cols.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    if (c.date) col.numFmt = "dd.mm.yyyy";
    if (c.list && listRefs[c.list]) {
      for (let r = 2; r <= last; r++) {
        ws.getCell(r, i + 1).dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [listRefs[c.list]],
          showErrorMessage: true,
          error: "Alegeți o valoare din listă.",
        };
      }
    }
    if (!c.date) col.numFmt = "@"; // keep CNP, IBAN, codes as text
  });
  return ws;
}

const toExcelDate = (d: string | null | undefined) =>
  d ? new Date(`${d}T00:00:00Z`) : null;

export async function buildWorkbook(
  companyId: string,
  opts: { withData: boolean },
) {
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
    "• Foaia Modificări: un rând = o modificare a contractului cu marca dată, de la data aplicării. Completați doar coloanele care se schimbă (gol = rămâne la fel).",
    "  Rândurile cu aceeași marcă și aceeași dată formează o singură modificare (un singur act adițional). Data în viitor = modificare programată.",
    "• Foaia Suspendări: temeiul din listă; la „Alt temei” completați motivul, articolul și temeiul legal. Data reluării se completează doar dacă activitatea a fost reluată.",
    "• Foaia Încetări: temeiul din listă; la „Alt temei” completați temeiul legal și categoria. CO cuvenit gol = calculat proporțional; CO de compensat gol = cuvenit − efectuat.",
    "• Modificările, suspendările și încetările se referă la marcă: contractul poate exista deja în platformă sau poate fi creat în foaia Contracte din același fișier.",
    "• La export, foile Modificări, Suspendări și Încetări sunt goale (istoricul se vede în fișa angajatului).",
    "• Concediile se vor importa într-o etapă următoare.",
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
    if (values.length)
      refs[key] = `Liste!$${letter}$2:$${letter}$${values.length + 1}`;
  });

  let personRows: Record<string, unknown>[] = [];
  let contractRows: Record<string, unknown>[] = [];
  let dependentRows: Record<string, unknown>[] = [];
  if (opts.withData) {
    ({ personRows, contractRows, dependentRows } = await exportRows(
      companyId,
      l,
    ));
  } else {
    personRows = [
      {
        cnp: "1850315400017",
        lastName: EXAMPLE_MARK,
        firstName: "Ion",
        citizenship: "română",
        idDocType: ID_DOC_TYPES[0],
        idSeries: "RX",
        idNumber: "123456",
        domicileAddress: "București, Str. Exemplu nr. 1",
      },
    ];
    contractRows = [
      {
        cnp: "1850315400017",
        employeeNo: "999",
        number: EXAMPLE_MARK,
        signedOn: toExcelDate("2027-01-04"),
        startDate: toExcelDate("2027-01-04"),
        durationType: DURATION_LABELS.indefinite,
        jobTitle: "Operator",
        corCode: "432102",
        functionType: FUNCTION_TYPE_LABELS.execution,
        normType: NORM_LABELS.full,
        workMode: WORK_MODE_LABELS.office,
        baseSalary: 5000,
        annualLeaveDays: 21,
      },
    ];
    dependentRows = [
      {
        employee: "1850315400017",
        name: EXAMPLE_MARK,
        relation: "Copil",
        fromDate: toExcelDate("2027-01-01"),
      },
    ];
  }
  addSheet(wb, SHEETS.persons, PERSON_COLS, refs, personRows);
  addSheet(wb, SHEETS.contracts, CONTRACT_COLS, refs, contractRows);
  addSheet(wb, SHEETS.dependents, DEPENDENT_COLS, refs, dependentRows);
  const example = (rows: Record<string, unknown>[]) =>
    opts.withData ? [] : rows;
  addSheet(
    wb,
    SHEETS.changes,
    CHANGE_COLS,
    refs,
    example([
      {
        employeeNo: EXAMPLE_MARK,
        effectiveDate: toExcelDate("2027-06-01"),
        reason: "Promovare",
        jobTitle: "Operator senior",
        baseSalary: 5600,
      },
    ]),
  );
  addSheet(
    wb,
    SHEETS.suspensions,
    SUSPENSION_COLS,
    refs,
    example([
      {
        employeeNo: EXAMPLE_MARK,
        reason: SUSPENSION_REASONS[2].label,
        startDate: toExcelDate("2027-07-01"),
        plannedEndDate: toExcelDate("2027-07-31"),
      },
    ]),
  );
  addSheet(
    wb,
    SHEETS.terminations,
    TERMINATION_COLS,
    refs,
    example([
      {
        employeeNo: EXAMPLE_MARK,
        basis: TERMINATION_BASES[2].label,
        terminationDate: toExcelDate("2027-09-01"),
      },
    ]),
  );
  if (!opts.withData)
    for (const name of Object.values(SHEETS))
      wb.getWorksheet(name)!.getRow(2).font = {
        italic: true,
        color: { argb: "FF888888" },
      };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function exportRows(companyId: string, l: Lookups) {
  return withContext({ companyId }, async (tx) => {
    const persons = await tx
      .select()
      .from(person)
      .orderBy(asc(person.lastName), asc(person.firstName));
    const contracts = await tx
      .select()
      .from(contract)
      .orderBy(asc(contract.startDate));
    const deps = await tx.select().from(dependent);
    const byId = new Map(persons.map((p) => [p.id, p]));
    const firstMarca = new Map<string, string>();
    for (const c of contracts)
      if (!firstMarca.has(c.personId)) firstMarca.set(c.personId, c.employeeNo);
    const personRef = (id: string) =>
      byId.get(id)?.cnp ?? firstMarca.get(id) ?? "";
    const name = <T extends { id: string }>(
      list: T[],
      id: string | null,
      f: (x: T) => string,
    ) =>
      id
        ? list.find((x) => x.id === id)
          ? f(list.find((x) => x.id === id)!)
          : ""
        : "";
    const dateCols = (cols: Col[], row: Record<string, unknown>) => {
      for (const c of cols)
        if (c.date) row[c.key] = toExcelDate(row[c.key] as string | null);
      return row;
    };
    return {
      personRows: persons.map((p) =>
        dateCols(PERSON_COLS, {
          ...p,
          foreignKey: p.cnp ? "" : (firstMarca.get(p.id) ?? ""),
        }),
      ),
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
      dependentRows: deps.map((d) =>
        dateCols(DEPENDENT_COLS, { ...d, employee: personRef(d.personId) }),
      ),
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
    if ("richText" in v)
      return v.richText
        .map((t) => t.text)
        .join("")
        .trim();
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
  if (!ws)
    return {
      missing: true,
      rows: [] as { row: number; values: Record<string, string> }[],
    };
  const header = (ws.getRow(1).values as ExcelJS.CellValue[]).map((v) =>
    cellText(v),
  );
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
  persons: {
    key: string;
    row: number;
    existingId: string | null;
    name: string;
    data: Record<string, unknown>;
    overwrites: string[];
  }[];
  contracts: {
    personKey: string;
    row: number;
    existingId: string | null;
    employeeNo: string;
    data: Record<string, unknown>;
    managerKey: string | null;
    overwrites: string[];
  }[];
  dependents: {
    personKey: string;
    row: number;
    data: Record<string, unknown>;
  }[];
  /** Overlay of the changed columns (list values already as codes / ids); manager as a person key. */
  changes?: {
    employeeNo: string;
    row: number;
    effectiveDate: string;
    reason: string;
    values: Record<string, unknown>;
    managerKey: string | null;
  }[];
  suspensions?: {
    employeeNo: string;
    row: number;
    raw: Record<string, unknown>;
    resumedOn: string | null;
  }[];
  terminations?: {
    employeeNo: string;
    row: number;
    raw: Record<string, string>;
  }[];
};
export type ImportSummary = {
  personsNew: number;
  personsUpdated: number;
  contractsNew: number;
  contractsUpdated: number;
  dependents: number;
  changes: number;
  suspensions: number;
  terminations: number;
};
export type ImportCheck = {
  batchId: string | null;
  errors: ImportIssue[];
  plan: ImportPlan;
  summary: ImportSummary;
};

const PERSON_LABEL = Object.fromEntries(
  PERSON_COLS.map((c) => [c.key, c.header]),
);
const CONTRACT_LABEL = Object.fromEntries(
  CONTRACT_COLS.map((c) => [c.key, c.header]),
);

export async function checkImport(
  actor: AuditActor,
  companyId: string,
  fileName: string,
  bytes: ArrayBuffer,
  today = todayIso(),
): Promise<ImportCheck> {
  const wb = new ExcelJS.Workbook();
  const errors: ImportIssue[] = [];
  const plan: ImportPlan = {
    persons: [],
    contracts: [],
    dependents: [],
    changes: [],
    suspensions: [],
    terminations: [],
  };
  const empty: ImportCheck = {
    batchId: null,
    errors,
    plan,
    summary: {
      personsNew: 0,
      personsUpdated: 0,
      contractsNew: 0,
      contractsUpdated: 0,
      dependents: 0,
      changes: 0,
      suspensions: 0,
      terminations: 0,
    },
  };
  try {
    await wb.xlsx.load(bytes);
  } catch {
    errors.push({
      sheet: "—",
      row: 0,
      message:
        "Fișierul nu poate fi citit. Folosiți modelul descărcat din platformă (.xlsx).",
    });
    return empty;
  }
  const personsSheet = readSheet(wb, SHEETS.persons, PERSON_COLS);
  const contractsSheet = readSheet(wb, SHEETS.contracts, CONTRACT_COLS);
  const depsSheet = readSheet(wb, SHEETS.dependents, DEPENDENT_COLS);
  const changesSheet = readSheet(wb, SHEETS.changes, CHANGE_COLS);
  const suspensionsSheet = readSheet(wb, SHEETS.suspensions, SUSPENSION_COLS);
  const terminationsSheet = readSheet(
    wb,
    SHEETS.terminations,
    TERMINATION_COLS,
  );
  for (const [name, s] of [
    [SHEETS.persons, personsSheet],
    [SHEETS.contracts, contractsSheet],
  ] as const) {
    if (s.missing)
      errors.push({
        sheet: name,
        row: 0,
        message: `Lipsește foaia „${name}”.`,
      });
  }
  if (errors.length) return empty;

  const l = await getLookups(companyId);
  const db = await withContext({ companyId }, async (tx) => ({
    persons: await tx.select().from(person),
    contracts: await tx.select().from(contract),
  }));
  const dbPersonByCnp = new Map(
    db.persons.filter((p) => p.cnp).map((p) => [p.cnp!, p]),
  );
  const dbContractByMarca = new Map(db.contracts.map((c) => [c.employeeNo, c]));

  // ---- persons: key = CNP, or "M:<marca>" for foreigners without CNP
  const fileKeys = new Set<string>();
  for (const { row, values } of personsSheet.rows) {
    const issue = (message: string) =>
      errors.push({ sheet: SHEETS.persons, row, message });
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
      for (const i of parsed.error.issues)
        issue(`${PERSON_LABEL[String(i.path[0])] ?? i.path[0]}: ${i.message}`);
      continue;
    }
    const existing = cnp
      ? dbPersonByCnp.get(cnp)
      : db.persons.find(
          (p) =>
            !p.cnp &&
            db.contracts.some(
              (c) => c.personId === p.id && c.employeeNo === values.foreignKey,
            ),
        );
    const data = parsed.data as Record<string, unknown>;
    const overwrites = existing
      ? Object.entries(
          diffFields(
            existing as Record<string, unknown>,
            data,
            Object.keys(data),
          ),
        ).map(
          ([k, v]) =>
            `${PERSON_LABEL[k] ?? k}: ${v.old ?? "—"} → ${v.new ?? "—"}`,
        )
      : [];
    plan.persons.push({
      key,
      row,
      existingId: existing?.id ?? null,
      name: fullName(parsed.data),
      data,
      overwrites,
    });
  }

  // person reference from a contract / dependent row: CNP or marca
  const contractMarcaToKey = new Map<string, string>();
  for (const { values } of contractsSheet.rows) {
    const cnp = values.cnp ? normaliseCnp(values.cnp) : "";
    if (values.employeeNo)
      contractMarcaToKey.set(
        values.employeeNo,
        cnp || `M:${values.employeeNo}`,
      );
  }
  const resolvePerson = (ref: string): string | null => {
    const r = normaliseCnp(ref);
    if (!r) return null;
    if (fileKeys.has(r) || dbPersonByCnp.has(r)) return r;
    if (fileKeys.has(`M:${r}`)) return `M:${r}`;
    const fromFile = contractMarcaToKey.get(r);
    if (fromFile && (fileKeys.has(fromFile) || dbPersonByCnp.has(fromFile)))
      return fromFile;
    const c = dbContractByMarca.get(r);
    if (c) return `ID:${c.personId}`;
    return null;
  };
  const keyToDbId = (key: string) =>
    key.startsWith("ID:")
      ? key.slice(3)
      : (dbPersonByCnp.get(key)?.id ??
        plan.persons.find((p) => p.key === key)?.existingId ??
        null);

  // ---- contracts
  const reverseLists = {
    durationType: reverse(DURATION_LABELS),
    functionType: reverse(FUNCTION_TYPE_LABELS),
    normType: { ...reverse(NORM_LABELS), întreagă: "full", parțială: "part" },
    workMode: reverse(WORK_MODE_LABELS),
  };
  const byName = <T extends { id: string; name: string }>(
    list: T[],
    value: string,
  ) => list.find((x) => x.name.toLowerCase() === value.toLowerCase());
  const seenMarca = new Set<string>();
  for (const { row, values } of contractsSheet.rows) {
    const issue = (message: string) =>
      errors.push({ sheet: SHEETS.contracts, row, message });
    const cnp = values.cnp ? normaliseCnp(values.cnp) : "";
    const personKey = cnp
      ? fileKeys.has(cnp) || dbPersonByCnp.has(cnp)
        ? cnp
        : null
      : fileKeys.has(`M:${values.employeeNo}`)
        ? `M:${values.employeeNo}`
        : null;
    if (!personKey) {
      issue(
        cnp
          ? `Persoana cu CNP ${cnp} nu există nici în foaia Angajați, nici în platformă.`
          : "Lipsește CNP-ul angajatului (sau rândul din Angajați pentru străinul cu această marcă).",
      );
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
        if (!code)
          issue(`${CONTRACT_LABEL[field]}: valoarea „${v}” nu este în listă.`);
        mapped[field] = code ?? "";
      }
    }
    const ref = <T extends { id: string; name: string }>(
      field: string,
      list: T[],
      label: string,
    ) => {
      const v = values[field];
      if (!v) return undefined;
      const found = byName(list, v);
      if (!found) issue(`${label} inexistent: „${v}”.`);
      return found?.id;
    };
    mapped.workScheduleId = ref(
      "workSchedule",
      l.schedules,
      "Program de lucru",
    );
    mapped.workPointId = ref("workPoint", l.workPoints, "Punct de lucru");
    mapped.departmentId = ref("department", l.departments, "Departament");
    if (values.team) {
      const t = l.teams.find(
        (x) =>
          x.name.toLowerCase() === values.team.toLowerCase() &&
          (!mapped.departmentId || x.departmentId === mapped.departmentId),
      );
      if (!t)
        issue(`Echipă inexistentă în departamentul ales: „${values.team}”.`);
      mapped.teamId = t?.id;
    }
    if (values.costCenter) {
      const cc = l.costCenters.find(
        (x) => x.code.toLowerCase() === values.costCenter.toLowerCase(),
      );
      if (!cc) issue(`Centru de cost inexistent: „${values.costCenter}”.`);
      mapped.costCenterId = cc?.id;
    }
    let managerKey: string | null = null;
    if (values.manager) {
      managerKey = resolvePerson(values.manager);
      if (!managerKey)
        issue(
          `Manager inexistent: „${values.manager}” (nu există această marcă sau acest CNP).`,
        );
    }
    const parsed = contractInput.safeParse(mapped);
    if (!parsed.success) {
      for (const i of parsed.error.issues)
        issue(
          `${CONTRACT_LABEL[String(i.path[0])] ?? i.path[0]}: ${i.message}`,
        );
      continue;
    }
    const rule = probationRule(parsed.data);
    if (
      parsed.data.probationDays !== undefined &&
      parsed.data.probationDays > rule.maxDays
    ) {
      issue(`Zile probă: depășește maximul legal. ${rule.label}`);
      continue;
    }
    const existing = dbContractByMarca.get(values.employeeNo);
    if (existing) {
      const ownerId = keyToDbId(personKey);
      if (ownerId && existing.personId !== ownerId) {
        issue(
          `Marca ${values.employeeNo} aparține deja altei persoane din platformă.`,
        );
        continue;
      }
    }
    const data = parsed.data as Record<string, unknown>;
    const compare = { ...data };
    delete compare.probationDays;
    const overwrites = existing
      ? Object.entries(
          diffFields(
            existing as Record<string, unknown>,
            compare,
            Object.keys(compare),
          ),
        )
          .filter(
            ([k, v]) =>
              !(k === "baseSalary" || k === "mealTicketValue") ||
              Number(v.old) !== Number(v.new),
          )
          .map(
            ([k, v]) =>
              `${CONTRACT_LABEL[k] ?? k}: ${v.old ?? "—"} → ${v.new ?? "—"}`,
          )
      : [];
    plan.contracts.push({
      personKey,
      row,
      existingId: existing?.id ?? null,
      employeeNo: values.employeeNo,
      data,
      managerKey,
      overwrites,
    });
  }

  // ---- reporting-line cycles (database + file together)
  const pid = (key: string) => keyToDbId(key) ?? `NEW:${key}`;
  const edges = db.contracts
    .filter(
      (c) =>
        c.status !== "terminated" &&
        !plan.contracts.some((p) => p.existingId === c.id),
    )
    .map((c) => ({ personId: c.personId, managerPersonId: c.managerPersonId }));
  for (const c of plan.contracts) {
    const personId = pid(c.personKey);
    const managerId = c.managerKey ? pid(c.managerKey) : null;
    if (managerId && createsCycle(edges, personId, managerId)) {
      errors.push({
        sheet: SHEETS.contracts,
        row: c.row,
        message: `Managerul ales ar crea un cerc în ierarhie (marca ${c.employeeNo}).`,
      });
    } else edges.push({ personId, managerPersonId: managerId });
  }

  // ---- dependents
  for (const { row, values } of depsSheet.rows) {
    const issue = (message: string) =>
      errors.push({ sheet: SHEETS.dependents, row, message });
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

  // ---- dated events, by marcă (existing contract or one created in this file)
  const knownMarca = (marca: string) =>
    dbContractByMarca.has(marca) ||
    plan.contracts.some((c) => c.employeeNo === marca);
  const terminatedInDb = (marca: string) =>
    dbContractByMarca.get(marca)?.status === "terminated";

  const changeGroups = new Map<
    string,
    NonNullable<ImportPlan["changes"]>[number]
  >();
  for (const { row, values } of changesSheet.rows) {
    const issue = (message: string) =>
      errors.push({ sheet: SHEETS.changes, row, message });
    if (!values.employeeNo || !knownMarca(values.employeeNo)) {
      issue(
        `Marca „${values.employeeNo || "—"}” nu există nici în platformă, nici în foaia Contracte.`,
      );
      continue;
    }
    if (
      !values.effectiveDate ||
      !/^\d{4}-\d{2}-\d{2}$/.test(values.effectiveDate)
    ) {
      issue("Data aplicării lipsește sau nu este o dată (zz.ll.aaaa).");
      continue;
    }
    const overlay: Record<string, unknown> = {};
    let managerKey: string | null = null;
    for (const key of CHANGEABLE) {
      const v = values[key];
      if (!v) continue;
      if (key in reverseLists) {
        const code = (reverseLists as Record<string, Record<string, string>>)[
          key
        ][v.toLowerCase()];
        if (!code)
          issue(`${CONTRACT_LABEL[key]}: valoarea „${v}” nu este în listă.`);
        else overlay[key] = code;
      } else if (key === "workSchedule")
        overlay.workScheduleId = ref(
          "workSchedule",
          l.schedules,
          "Program de lucru",
        );
      else if (key === "workPoint")
        overlay.workPointId = ref("workPoint", l.workPoints, "Punct de lucru");
      else if (key === "department")
        overlay.departmentId = ref("department", l.departments, "Departament");
      else if (key === "team") {
        const t = l.teams.find((x) => x.name.toLowerCase() === v.toLowerCase());
        if (!t) issue(`Echipă inexistentă: „${v}”.`);
        else overlay.teamId = t.id;
      } else if (key === "costCenter") {
        const cc = l.costCenters.find(
          (x) => x.code.toLowerCase() === v.toLowerCase(),
        );
        if (!cc) issue(`Centru de cost inexistent: „${v}”.`);
        else overlay.costCenterId = cc.id;
      } else if (key === "manager") {
        managerKey = resolvePerson(v);
        if (!managerKey)
          issue(
            `Manager inexistent: „${v}” (nu există această marcă sau acest CNP).`,
          );
      } else overlay[key] = v;
    }
    function ref<T extends { id: string; name: string }>(
      field: string,
      list: T[],
      label: string,
    ) {
      const found = byName(list, values[field]);
      if (!found) issue(`${label} inexistent: „${values[field]}”.`);
      return found?.id;
    }
    if (!Object.keys(overlay).length && !managerKey) {
      issue("Rândul nu modifică nimic: completați cel puțin o coloană.");
      continue;
    }
    const groupKey = `${values.employeeNo}|${values.effectiveDate}`;
    const group = changeGroups.get(groupKey);
    if (!group) {
      changeGroups.set(groupKey, {
        employeeNo: values.employeeNo,
        row,
        effectiveDate: values.effectiveDate,
        reason: values.reason ?? "",
        values: overlay,
        managerKey,
      });
      continue;
    }
    for (const [k, v] of Object.entries(overlay)) {
      if (k in group.values && group.values[k] !== v)
        issue(
          `Marca ${values.employeeNo}, ${formatRo(values.effectiveDate)}: valori diferite pentru aceeași coloană (rândul ${group.row}).`,
        );
      group.values[k] = v;
    }
    if (managerKey) group.managerKey = managerKey;
    if (values.reason)
      group.reason = [group.reason, values.reason].filter(Boolean).join("; ");
  }
  plan.changes = [...changeGroups.values()].sort(
    (a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.row - b.row,
  );

  const fieldMessages = (fe: FieldErrors, labels: Record<string, string>) =>
    Object.entries(fe).flatMap(([k, msgs]) =>
      (msgs ?? []).map((m) => (k === "_form" ? m : `${labels[k] ?? k}: ${m}`)),
    );

  const SUSPENSION_LABEL = Object.fromEntries(
    SUSPENSION_COLS.map((c) => [c.key, c.header]),
  );
  for (const { row, values } of suspensionsSheet.rows) {
    const issue = (message: string) =>
      errors.push({ sheet: SHEETS.suspensions, row, message });
    if (!values.employeeNo || !knownMarca(values.employeeNo)) {
      issue(
        `Marca „${values.employeeNo || "—"}” nu există nici în platformă, nici în foaia Contracte.`,
      );
      continue;
    }
    const reason = SUSPENSION_REASONS.find(
      (r) => r.label.toLowerCase() === (values.reason ?? "").toLowerCase(),
    );
    if (!reason) {
      issue(
        values.reason
          ? `Temei suspendare: valoarea „${values.reason}” nu este în listă.`
          : "Alegeți temeiul suspendării.",
      );
      continue;
    }
    const raw = {
      reasonCode: reason.code,
      startDate: values.startDate,
      plannedEndDate: values.plannedEndDate,
      requestNo: values.requestNo,
      requestDate: values.requestDate,
      title: values.title,
      article: values.article,
      legalBasis: values.legalBasis,
      note: values.note,
    };
    const parsed = parseSuspension(raw);
    if (!parsed.ok) {
      for (const m of fieldMessages(parsed.fieldErrors, {
        ...SUSPENSION_LABEL,
        reasonCode: SUSPENSION_LABEL.reason,
      }))
        issue(m);
      continue;
    }
    if (values.resumedOn && values.resumedOn <= parsed.values.d.startDate) {
      issue("Data reluării trebuie să fie după data de început.");
      continue;
    }
    plan.suspensions!.push({
      employeeNo: values.employeeNo,
      row,
      raw,
      resumedOn: values.resumedOn || null,
    });
  }

  const TERMINATION_LABEL = Object.fromEntries(
    TERMINATION_COLS.map((c) => [c.key, c.header]),
  );
  const terminated = new Set<string>();
  for (const { row, values } of terminationsSheet.rows) {
    const issue = (message: string) =>
      errors.push({ sheet: SHEETS.terminations, row, message });
    if (!values.employeeNo || !knownMarca(values.employeeNo)) {
      issue(
        `Marca „${values.employeeNo || "—"}” nu există nici în platformă, nici în foaia Contracte.`,
      );
      continue;
    }
    if (
      terminated.has(values.employeeNo) ||
      terminatedInDb(values.employeeNo)
    ) {
      issue(
        `Contractul cu marca ${values.employeeNo} este deja încetat (sau apare de două ori în foaie).`,
      );
      continue;
    }
    const basis = TERMINATION_BASES.find(
      (b) => b.label.toLowerCase() === (values.basis ?? "").toLowerCase(),
    );
    if (!basis) {
      issue(
        values.basis
          ? `Temei încetare: valoarea „${values.basis}” nu este în listă.`
          : "Alegeți temeiul încetării.",
      );
      continue;
    }
    const category = values.category
      ? Object.entries(TERMINATION_CATEGORY_LABELS).find(
          ([, label]) => label.toLowerCase() === values.category.toLowerCase(),
        )?.[0]
      : "";
    if (category === undefined) {
      issue(`Categorie: valoarea „${values.category}” nu este în listă.`);
      continue;
    }
    const raw: Record<string, string> = {
      ...values,
      basisCode: basis.code,
      category: category ?? "",
    };
    delete raw.basis;
    delete raw.employeeNo;
    const parsed = parseTermination(raw);
    if (!parsed.ok) {
      for (const m of fieldMessages(parsed.fieldErrors, {
        ...TERMINATION_LABEL,
        basisCode: TERMINATION_LABEL.basis,
      }))
        issue(m);
      continue;
    }
    terminated.add(values.employeeNo);
    plan.terminations!.push({ employeeNo: values.employeeNo, row, raw });
  }

  const summary: ImportSummary = {
    personsNew: plan.persons.filter((p) => !p.existingId).length,
    personsUpdated: plan.persons.filter(
      (p) => p.existingId && p.overwrites.length,
    ).length,
    contractsNew: plan.contracts.filter((c) => !c.existingId).length,
    contractsUpdated: plan.contracts.filter(
      (c) => c.existingId && c.overwrites.length,
    ).length,
    dependents: plan.dependents.length,
    changes: plan.changes.length,
    suspensions: plan.suspensions!.length,
    terminations: plan.terminations!.length,
  };
  if (errors.length) return { ...empty, summary, plan };

  // Events depend on the state of each contract on its date: try the whole
  // import in a transaction that is always rolled back, and report the rows
  // the platform would refuse.
  if (summary.changes || summary.suspensions || summary.terminations) {
    try {
      await withContext({ companyId }, async (tx) => {
        await applyPlan(tx, actor, companyId, plan, today);
        throw new DryRunDone();
      });
    } catch (err) {
      if (err instanceof RowError) errors.push(err.issue);
      else if (!(err instanceof DryRunDone)) throw err;
    }
    if (errors.length) return { ...empty, summary, plan };
  }
  const [batch] = await withContext({ companyId }, (tx) =>
    tx
      .insert(importBatch)
      .values({
        companyId,
        fileName,
        payload: plan,
        createdByUserId: actor.userId,
      })
      .returning({ id: importBatch.id }),
  );
  return { batchId: batch.id, errors, plan, summary };
}

// ------------------------------------------------------------------ apply

class DryRunDone extends Error {}
class RowError extends Error {
  constructor(public issue: ImportIssue) {
    super(issue.message);
  }
}

export async function applyImport(
  actor: AuditActor,
  companyId: string,
  batchId: string,
  today = todayIso(),
): Promise<{ ok: true; summary: string } | { ok: false; message: string }> {
  try {
    return await withContext({ companyId }, async (tx) => {
      const [batch] = await tx
        .select()
        .from(importBatch)
        .where(
          and(
            eq(importBatch.id, batchId),
            eq(importBatch.createdByUserId, actor.userId),
          ),
        );
      if (!batch || batch.status !== "checked")
        return {
          ok: false as const,
          message:
            "Importul nu mai este disponibil. Încărcați din nou fișierul.",
        };
      if (Date.now() - batch.createdAt.getTime() > 60 * 60 * 1000)
        return {
          ok: false as const,
          message: "Verificarea a expirat (o oră). Încărcați din nou fișierul.",
        };
      const plan = batch.payload as ImportPlan;
      await applyPlan(tx, actor, companyId, plan, today);
      await tx
        .update(importBatch)
        .set({ status: "applied", appliedAt: new Date() })
        .where(eq(importBatch.id, batchId));
      const parts = [
        `${plan.persons.length} persoane`,
        `${plan.contracts.length} contracte`,
        `${plan.dependents.length} persoane în întreținere`,
      ];
      if (plan.changes?.length) parts.push(`${plan.changes.length} modificări`);
      if (plan.suspensions?.length)
        parts.push(`${plan.suspensions.length} suspendări`);
      if (plan.terminations?.length)
        parts.push(`${plan.terminations.length} încetări`);
      const summary = parts.join(", ");
      await recordAudit(tx, actor, {
        companyId,
        action: "import.applied",
        entityType: "import_batch",
        entityId: batchId,
        summary: `${batch.fileName}: ${summary}`,
      });
      return { ok: true as const, summary };
    });
  } catch (err) {
    // Something changed since the check (e.g. a contract was terminated meanwhile): nothing was saved.
    if (err instanceof RowError)
      return {
        ok: false,
        message: `Nu s-a salvat nimic. ${err.issue.sheet}, rândul ${err.issue.row}: ${err.issue.message}`,
      };
    throw err;
  }
}

/** Saves a checked plan inside the caller's transaction. Throws RowError for an event the platform refuses. */
async function applyPlan(
  tx: Tx,
  actor: AuditActor,
  companyId: string,
  plan: ImportPlan,
  today: string,
) {
  const keyToId = new Map<string, string>();
  for (const p of plan.persons) {
    if (p.existingId) {
      if (p.overwrites.length) {
        await tx
          .update(person)
          .set({ ...(p.data as object), updatedAt: new Date() })
          .where(eq(person.id, p.existingId));
        await recordAudit(tx, actor, {
          companyId,
          action: "person.updated",
          entityType: "person",
          entityId: p.existingId,
          summary: `${p.name} (import Excel)`,
        });
      }
      keyToId.set(p.key, p.existingId);
    } else {
      const [row] = await tx
        .insert(person)
        .values({
          ...(p.data as object),
          companyId,
        } as typeof person.$inferInsert)
        .returning({ id: person.id });
      await recordAudit(tx, actor, {
        companyId,
        action: "person.created",
        entityType: "person",
        entityId: row.id,
        summary: `${p.name} (import Excel)`,
      });
      keyToId.set(p.key, row.id);
    }
  }
  const resolve = async (key: string) => {
    if (keyToId.has(key)) return keyToId.get(key)!;
    if (key.startsWith("ID:")) return key.slice(3);
    const [p] = await tx
      .select({ id: person.id })
      .from(person)
      .where(eq(person.cnp, key));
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
          .set({
            ...Object.fromEntries(
              Object.entries(rest).map(([k, v]) => [k, v ?? null]),
            ),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(contract.id, c.existingId),
              ne(contract.status, "terminated"),
            ),
          );
        await recordAudit(tx, actor, {
          companyId,
          action: "contract.corrected",
          entityType: "contract",
          entityId: c.existingId,
          summary: `Marca ${c.employeeNo} (import Excel): ${c.overwrites.join("; ")}`,
        });
      }
    } else {
      const id = await insertContractRow(
        tx,
        companyId,
        personId,
        data as ContractInput & { managerPersonId: string | null },
      );
      await recordAudit(tx, actor, {
        companyId,
        action: "contract.created",
        entityType: "contract",
        entityId: id,
        summary: `Marca ${c.employeeNo} (import Excel)`,
      });
    }
  }
  for (const d of plan.dependents) {
    const personId = await resolve(d.personKey);
    const data = d.data as {
      name: string;
      cnp?: string;
      relation: string;
      fromDate: string;
      toDate?: string;
    };
    const dup = await tx
      .select({ id: dependent.id })
      .from(dependent)
      .where(
        and(
          eq(dependent.personId, personId),
          eq(dependent.name, data.name),
          eq(dependent.fromDate, data.fromDate),
        ),
      );
    if (dup.length) continue;
    await tx
      .insert(dependent)
      .values({
        companyId,
        personId,
        name: data.name,
        cnp: data.cnp ?? null,
        relation: data.relation,
        fromDate: data.fromDate,
        toDate: data.toDate ?? null,
      });
  }

  const contractOf = async (marca: string) => {
    const [c] = await tx
      .select()
      .from(contract)
      .where(eq(contract.employeeNo, marca));
    return c;
  };
  const refuse = (
    sheet: string,
    row: number,
    fe: FieldErrors,
    labels: Record<string, string>,
  ) => {
    const msg = Object.entries(fe)
      .flatMap(([k, msgs]) =>
        (msgs ?? []).map((m) =>
          k === "_form" ? m : `${labels[k] ?? k}: ${m}`,
        ),
      )
      .join(" ");
    throw new RowError({
      sheet,
      row,
      message: msg || "Rândul nu poate fi aplicat.",
    });
  };

  const changeLabels: Record<string, string> = {
    ...CONTRACT_LABEL,
    effectiveDate: "Data aplicării",
  };
  for (const key of CONTRACT_FIELD_KEYS)
    changeLabels[key] ??= CONTRACT_FIELDS[key].label;
  for (const ch of plan.changes ?? []) {
    const c = await contractOf(ch.employeeNo);
    if (!c)
      throw new RowError({
        sheet: SHEETS.changes,
        row: ch.row,
        message: `Marca ${ch.employeeNo} nu există.`,
      });
    const base = Object.fromEntries(
      CONTRACT_FIELD_KEYS.map((k) => [k, c[k] ?? ""]),
    );
    const values: Record<string, unknown> = {
      ...base,
      ...ch.values,
      effectiveDate: ch.effectiveDate,
      reason: ch.reason,
    };
    if (ch.managerKey) values.managerPersonId = await resolve(ch.managerKey);
    const parsed = contractChangeInput.safeParse(values);
    if (!parsed.success) {
      const fe: FieldErrors = {};
      for (const i of parsed.error.issues)
        (fe[String(i.path[0] ?? "_form")] ??= []).push(i.message);
      refuse(SHEETS.changes, ch.row, fe, changeLabels);
      continue;
    }
    try {
      await changeContractIn(tx, actor, companyId, c.id, parsed.data, today);
    } catch (err) {
      if (err instanceof InputError)
        refuse(SHEETS.changes, ch.row, err.fieldErrors, changeLabels);
      throw err;
    }
  }

  const suspensionLabels = Object.fromEntries(
    SUSPENSION_COLS.map((c) => [c.key, c.header]),
  );
  for (const s of plan.suspensions ?? []) {
    const c = await contractOf(s.employeeNo);
    const parsed = parseSuspension(s.raw);
    if (!c || !parsed.ok)
      throw new RowError({
        sheet: SHEETS.suspensions,
        row: s.row,
        message: `Marca ${s.employeeNo}: suspendarea nu poate fi aplicată.`,
      });
    const result = await suspendIn(
      tx,
      actor,
      companyId,
      c.id,
      parsed.values,
      today,
    );
    if (!result.ok)
      refuse(SHEETS.suspensions, s.row, result.fieldErrors, suspensionLabels);
    else if (s.resumedOn) {
      const ended = await endSuspensionIn(
        tx,
        actor,
        companyId,
        result.suspensionId,
        s.resumedOn,
        today,
      );
      if (!ended.ok)
        refuse(SHEETS.suspensions, s.row, ended.fieldErrors, suspensionLabels);
    }
  }

  const terminationLabels = Object.fromEntries(
    TERMINATION_COLS.map((c) => [c.key, c.header]),
  );
  for (const t of plan.terminations ?? []) {
    const c = await contractOf(t.employeeNo);
    if (!c)
      throw new RowError({
        sheet: SHEETS.terminations,
        row: t.row,
        message: `Marca ${t.employeeNo} nu există.`,
      });
    // Leave balance like the termination form: earned pro rata until the last day worked.
    const raw = { ...t.raw };
    if (!raw.leaveDue && raw.terminationDate)
      raw.leaveDue = String(
        leaveEarned(
          c.annualLeaveDays,
          c.startDate,
          lastWorkedDay(raw.terminationDate),
        ),
      );
    if (!raw.leaveToCompensate)
      raw.leaveToCompensate = String(
        Math.max(0, Number(raw.leaveDue || 0) - Number(raw.leaveTaken || 0)),
      );
    const parsed = parseTermination(raw);
    if (!parsed.ok)
      refuse(SHEETS.terminations, t.row, parsed.fieldErrors, terminationLabels);
    else {
      const result = await terminateIn(
        tx,
        actor,
        companyId,
        c.id,
        parsed.values,
        today,
      );
      if (!result.ok)
        refuse(
          SHEETS.terminations,
          t.row,
          result.fieldErrors,
          terminationLabels,
        );
    }
  }
}

export async function discardImport(
  actor: AuditActor,
  companyId: string,
  batchId: string,
) {
  await withContext({ companyId }, (tx) =>
    tx
      .update(importBatch)
      .set({ status: "discarded" })
      .where(
        and(
          eq(importBatch.id, batchId),
          eq(importBatch.createdByUserId, actor.userId),
          eq(importBatch.status, "checked"),
        ),
      ),
  );
}

export const exportFileName = (prefix: string) =>
  `${prefix}-${formatRo(new Date().toISOString().slice(0, 10)).replaceAll(".", "-")}.xlsx`;
