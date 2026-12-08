// Menus per role (SPEC §9). A user with several roles sees the sections of all
// of them. Items planned for later stages are shown greyed out with the stage.
import type { Role } from "./access";

export const CURRENT_STAGE = 7;

export type NavIcon =
  | "dashboard" | "users" | "calendar" | "clock" | "sliders" | "wallet" | "inbox" | "file" | "book" | "check"
  | "network" | "chart" | "bell" | "settings" | "history" | "building" | "user-cog" | "briefcase" | "home" | "user" | "contact" | "target";
export type NavItem = { href: string; label: string; stage: number; icon: NavIcon; group?: string };
export type NavSection = { key: string; title: string; roles: Role[]; items: NavItem[] };

const SECTIONS: NavSection[] = [
  {
    key: "admin",
    title: "Administrare platformă",
    roles: ["platform_admin"],
    items: [
      { href: "/admin/companies", label: "Firme", stage: 1, icon: "building" },
      { href: "/admin/users", label: "Utilizatori", stage: 1, icon: "user-cog" },
      { href: "/admin/providers", label: "Furnizori payroll", stage: 6, icon: "briefcase" },
      { href: "/admin/audit", label: "Jurnal", stage: 1, icon: "history" },
    ],
  },
  {
    key: "hr",
    title: "HR",
    roles: ["hr"],
    items: [
      { href: "/app", label: "Panou", stage: 1, icon: "dashboard" },
      { href: "/app/alerts", label: "Alerte", stage: 7, icon: "bell" },
      { href: "/app/employees", label: "Angajați", stage: 2, icon: "users", group: "Personal" },
      { href: "/app/org-chart", label: "Organigramă", stage: 2, icon: "network", group: "Personal" },
      { href: "/app/leave", label: "Concedii", stage: 4, icon: "calendar", group: "Personal" },
      { href: "/app/evaluations", label: "Evaluări", stage: 7, icon: "target", group: "Personal" },
      { href: "/app/timesheet", label: "Pontaj", stage: 5, icon: "clock", group: "Timp și salarizare" },
      { href: "/app/variables", label: "Variabilele lunii", stage: 5, icon: "sliders", group: "Timp și salarizare" },
      { href: "/app/payroll", label: "Luna de salarizare", stage: 6, icon: "wallet", group: "Timp și salarizare" },
      { href: "/app/requests", label: "Solicitări", stage: 6, icon: "inbox", group: "Documente" },
      { href: "/app/documents", label: "Documente", stage: 3, icon: "file", group: "Documente" },
      { href: "/app/registers", label: "Registre", stage: 3, icon: "book", group: "Documente" },
      { href: "/app/acknowledgements", label: "Documente de luat la cunoștință", stage: 7, icon: "check", group: "Documente" },
      { href: "/app/reports", label: "Rapoarte", stage: 7, icon: "chart", group: "Analiză" },
      { href: "/app/audit", label: "Jurnal", stage: 1, icon: "history", group: "Analiză" },
      { href: "/app/settings", label: "Setări firmă", stage: 1, icon: "settings", group: "Configurare" },
    ],
  },
  {
    key: "manager",
    title: "Echipa mea",
    roles: ["manager"],
    items: [
      { href: "/app/team/approvals", label: "De aprobat", stage: 4, icon: "inbox" },
      { href: "/app/team/calendar", label: "Calendar", stage: 4, icon: "calendar" },
      { href: "/app/team/alerts", label: "Alerte", stage: 4, icon: "bell" },
      { href: "/app/team", label: "Listă", stage: 4, icon: "users" },
      { href: "/app/team/hours", label: "Ore și absențe", stage: 5, icon: "clock" },
      { href: "/app/team/evaluations", label: "Evaluări", stage: 7, icon: "target" },
    ],
  },
  {
    key: "employee",
    title: "Contul meu de angajat",
    roles: ["employee"],
    items: [
      { href: "/app/me", label: "Acasă", stage: 4, icon: "home" },
      { href: "/app/me/requests", label: "Cereri", stage: 4, icon: "calendar" },
      { href: "/app/me/document-requests", label: "Solicitări", stage: 6, icon: "inbox" },
      { href: "/app/me/documents", label: "Documente", stage: 4, icon: "file" },
      { href: "/app/me/evaluations", label: "Evaluări", stage: 7, icon: "target" },
      { href: "/app/me/profile", label: "Profil", stage: 4, icon: "user" },
      { href: "/app/colleagues", label: "Colegi", stage: 4, icon: "contact" },
    ],
  },
  {
    key: "provider",
    title: "Furnizor payroll",
    roles: ["payroll_provider"],
    items: [{ href: "/provider", label: "Clienții mei", stage: 6, icon: "briefcase" }],
  },
];

export function navigationFor(roles: Set<Role>): NavSection[] {
  return SECTIONS.filter((s) => s.roles.some((r) => roles.has(r)));
}

export const isAvailable = (item: NavItem) => item.stage <= CURRENT_STAGE;
