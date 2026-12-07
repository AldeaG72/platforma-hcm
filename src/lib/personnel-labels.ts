// Romanian labels and value lists for personnel data (SPEC §11: proposed by
// the developer, to be validated by the product owner).

export const DURATION_LABELS = { indefinite: "Nedeterminată", fixed: "Determinată" } as const;
export const FUNCTION_TYPE_LABELS = { execution: "Execuție", management: "Conducere" } as const;
export const NORM_LABELS = { full: "Normă întreagă", part: "Normă parțială" } as const;
export const WORK_MODE_LABELS = {
  office: "Birou",
  field: "Teren",
  hybrid: "Hibrid",
  telework: "Telemuncă",
  remote: "Remote",
} as const;
export const CONTRACT_STATUS_LABELS = { active: "Activ", suspended: "Suspendat", terminated: "Încetat" } as const;
export const GENDER_LABELS = { M: "Masculin", F: "Feminin" } as const;
export const SCHEDULE_KIND_LABELS = {
  fixed: "Program fix",
  shifts: "Ture cu model repetitiv",
  individual: "Program individual (lunar)",
} as const;

export const ID_DOC_TYPES = ["Carte de identitate", "Carte electronică de identitate", "Pașaport", "Permis de ședere", "Carte de rezidență"];
export const EDUCATION_LEVELS = ["Gimnaziu", "Școală profesională", "Liceu", "Postliceală", "Universitară (licență)", "Master", "Doctorat"];
export const MARITAL_STATUSES = ["Necăsătorit(ă)", "Căsătorit(ă)", "Divorțat(ă)", "Văduv(ă)"];
export const DEPENDENT_RELATIONS = ["Copil", "Soț/soție", "Părinte", "Alt membru de familie"];

export const DEFAULT_DOCUMENT_CATEGORIES: { name: string; isSensitive?: boolean }[] = [
  { name: "Identitate" },
  { name: "Domiciliu" },
  { name: "Studii" },
  { name: "Stare civilă" },
  { name: "IBAN" },
  { name: "Medicina muncii", isSensitive: true },
  { name: "SSM" },
  { name: "Contracte și acte semnate" },
  { name: "Concedii (documente justificative)", isSensitive: true },
  { name: "Adeverințe" },
  { name: "Fluturași" },
  { name: "Altele" },
];

/**
 * Contract fields that can change over time (SPEC §6.4). `addendum: true` =
 * a clause of the employment contract, changed through an addendum (AA).
 * Organisational fields (department, team, cost centre, manager) are recorded
 * in the history with their date but do not need an addendum.
 */
export const CONTRACT_FIELDS = {
  baseSalary: { label: "Salariu de bază brut", addendum: true },
  jobTitle: { label: "Funcție", addendum: true },
  corCode: { label: "Cod COR", addendum: true },
  functionType: { label: "Tip funcție", addendum: true },
  normType: { label: "Normă", addendum: true },
  hoursPerDay: { label: "Ore pe zi", addendum: true },
  workScheduleId: { label: "Program de lucru", addendum: true },
  workPointId: { label: "Punct de lucru", addendum: true },
  workMode: { label: "Mod de lucru", addendum: true },
  durationType: { label: "Durata contractului", addendum: true },
  endDate: { label: "Data de final a contractului", addendum: true },
  fixedTermReason: { label: "Temeiul duratei determinate", addendum: true },
  annualLeaveDays: { label: "Zile CO pe an", addendum: true },
  noticeResignationDays: { label: "Preaviz la demisie (zile lucrătoare)", addendum: true },
  noticeDismissalDays: { label: "Preaviz la concediere (zile lucrătoare)", addendum: true },
  mealTicketValue: { label: "Valoare tichet de masă", addendum: true },
  departmentId: { label: "Departament", addendum: false },
  teamId: { label: "Echipă", addendum: false },
  costCenterId: { label: "Centru de cost", addendum: false },
  managerPersonId: { label: "Manager", addendum: false },
} as const;

export type ContractField = keyof typeof CONTRACT_FIELDS;
export const CONTRACT_FIELD_KEYS = Object.keys(CONTRACT_FIELDS) as ContractField[];

/** Enum values shown in Romanian; other values are passed through. */
export function enumLabel(field: string, value: string | null): string | null {
  if (value === null) return null;
  const maps: Record<string, Record<string, string>> = {
    durationType: DURATION_LABELS,
    functionType: FUNCTION_TYPE_LABELS,
    normType: NORM_LABELS,
    workMode: WORK_MODE_LABELS,
  };
  return maps[field]?.[value] ?? value;
}

export const fullName = (p: { lastName: string; firstName: string }) => `${p.lastName} ${p.firstName}`;

export function formatMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return `${Number(value).toLocaleString("ro-RO", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} lei`;
}
