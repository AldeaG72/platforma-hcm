// Romanian labels for audit-log actions and fields.

export const ACTION_LABELS: Record<string, string> = {
  "auth.sign_in": "Autentificare",
  "auth.sign_in_failed": "Autentificare eșuată",
  "auth.locked": "Cont blocat temporar (încercări greșite)",
  "auth.password_changed": "Parolă schimbată",
  "auth.2fa_enabled": "Verificare în doi pași activată",
  "auth.2fa_disabled": "Verificare în doi pași dezactivată",
  "company.created": "Firmă creată",
  "company.updated": "Date firmă modificate",
  "company.activated": "Firmă reactivată",
  "company.deactivated": "Firmă dezactivată",
  "user.role_granted": "Rol acordat",
  "user.role_revoked": "Rol retras",
  "user.blocked": "Cont blocat",
  "user.unblocked": "Cont deblocat",
  "user.invitation_sent": "Invitație retrimisă",
  "work_point.created": "Punct de lucru adăugat",
  "work_point.updated": "Punct de lucru modificat",
  "department.created": "Departament adăugat",
  "department.updated": "Departament modificat",
  "team.created": "Echipă adăugată",
  "team.updated": "Echipă modificată",
  "cost_center.created": "Centru de cost adăugat",
  "cost_center.updated": "Centru de cost modificat",
  "holiday.added": "Zi liberă adăugată în calendar",
  "holiday.removed": "Sărbătoare scoasă din calendar",
  "holiday.restored": "Corecție de calendar anulată",
};

export const FIELD_LABELS: Record<string, string> = {
  name: "Denumire",
  registeredOffice: "Sediu",
  tradeRegisterNo: "Nr. Registrul Comerțului",
  cui: "CUI",
  legalRepName: "Reprezentant legal",
  legalRepTitle: "Calitate reprezentant",
  directorName: "Director",
  competentCourt: "Instanța competentă",
  isActive: "Activ",
  role: "Rol",
  status: "Stare",
  address: "Adresă",
  code: "Cod",
  departmentId: "Departament",
  date: "Data",
  kind: "Tip",
  reason: "Motiv",
};

export const actionLabel = (action: string) => ACTION_LABELS[action] ?? action;
export const fieldLabel = (field: string) => FIELD_LABELS[field] ?? field;

export function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (value === true) return "da";
  if (value === false) return "nu";
  if (value === "hr") return "HR";
  if (value === "employee") return "Angajat";
  return String(value);
}
