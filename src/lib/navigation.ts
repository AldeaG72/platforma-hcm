// Menus per role (SPEC §9). A user with several roles sees the sections of all
// of them. Items planned for later stages are shown greyed out with the stage.
import type { Role } from "./access";

export const CURRENT_STAGE = 7;

export type NavItem = { href: string; label: string; stage: number };
export type NavSection = { key: string; title: string; roles: Role[]; items: NavItem[] };

const SECTIONS: NavSection[] = [
  {
    key: "admin",
    title: "Administrare platformă",
    roles: ["platform_admin"],
    items: [
      { href: "/admin/companies", label: "Firme", stage: 1 },
      { href: "/admin/users", label: "Utilizatori", stage: 1 },
      { href: "/admin/providers", label: "Furnizori payroll", stage: 6 },
      { href: "/admin/audit", label: "Jurnal", stage: 1 },
    ],
  },
  {
    key: "hr",
    title: "HR",
    roles: ["hr"],
    items: [
      { href: "/app", label: "Panou", stage: 1 },
      { href: "/app/employees", label: "Angajați", stage: 2 },
      { href: "/app/leave", label: "Concedii", stage: 4 },
      { href: "/app/timesheet", label: "Pontaj", stage: 5 },
      { href: "/app/variables", label: "Variabilele lunii", stage: 5 },
      { href: "/app/payroll", label: "Luna de salarizare", stage: 6 },
      { href: "/app/requests", label: "Solicitări", stage: 6 },
      { href: "/app/documents", label: "Documente", stage: 3 },
      { href: "/app/registers", label: "Registre", stage: 3 },
      { href: "/app/acknowledgements", label: "Documente de luat la cunoștință", stage: 7 },
      { href: "/app/org-chart", label: "Organigramă", stage: 2 },
      { href: "/app/reports", label: "Rapoarte", stage: 7 },
      { href: "/app/alerts", label: "Alerte", stage: 7 },
      { href: "/app/settings", label: "Setări firmă", stage: 1 },
      { href: "/app/audit", label: "Jurnal", stage: 1 },
    ],
  },
  {
    key: "manager",
    title: "Echipa mea",
    roles: ["manager"],
    items: [
      { href: "/app/team/approvals", label: "De aprobat", stage: 4 },
      { href: "/app/team/calendar", label: "Calendar", stage: 4 },
      { href: "/app/team/alerts", label: "Alerte", stage: 4 },
      { href: "/app/team", label: "Listă", stage: 4 },
      { href: "/app/team/hours", label: "Ore și absențe", stage: 5 },
    ],
  },
  {
    key: "employee",
    title: "Contul meu de angajat",
    roles: ["employee"],
    items: [
      { href: "/app/me", label: "Acasă", stage: 4 },
      { href: "/app/me/requests", label: "Cereri", stage: 4 },
      { href: "/app/me/document-requests", label: "Solicitări", stage: 6 },
      { href: "/app/me/documents", label: "Documente", stage: 4 },
      { href: "/app/me/profile", label: "Profil", stage: 4 },
      { href: "/app/colleagues", label: "Colegi", stage: 4 },
    ],
  },
  {
    key: "provider",
    title: "Furnizor payroll",
    roles: ["payroll_provider"],
    items: [{ href: "/provider", label: "Clienții mei", stage: 6 }],
  },
];

export function navigationFor(roles: Set<Role>): NavSection[] {
  return SECTIONS.filter((s) => s.roles.some((r) => roles.has(r)));
}

export const isAvailable = (item: NavItem) => item.stage <= CURRENT_STAGE;
