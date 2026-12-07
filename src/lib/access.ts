// Role model (SPEC §2). Pure functions – no database access – so they can be
// unit-tested. Server-side enforcement lives in src/lib/viewer.ts.

export type Role = "platform_admin" | "hr" | "manager" | "employee" | "payroll_provider";

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: "Administrator platformă",
  hr: "HR",
  manager: "Manager",
  employee: "Angajat",
  payroll_provider: "Furnizor payroll",
};

export type Membership = { companyId: string; companyName: string; roles: Role[] };

/** The company the user works in: the remembered one if still valid, else the first. */
export function pickActiveCompany(memberships: Membership[], rememberedId?: string | null): Membership | null {
  if (!memberships.length) return null;
  return memberships.find((m) => m.companyId === rememberedId) ?? memberships[0];
}

/** All roles that apply in the active company, plus the platform-wide administrator role. */
export function effectiveRoles(isPlatformAdmin: boolean, active: Membership | null, isProvider = false): Set<Role> {
  const roles = new Set<Role>(active?.roles ?? []);
  if (isPlatformAdmin) roles.add("platform_admin");
  if (isProvider) roles.add("payroll_provider");
  return roles;
}

/** HR (in any company), payroll providers and platform administrators must use a second factor (SPEC §6.19). */
export function isPrivileged(isPlatformAdmin: boolean, memberships: Membership[], isProvider = false): boolean {
  return isPlatformAdmin || isProvider || memberships.some((m) => m.roles.includes("hr"));
}

export function mustSetUpSecondFactor(opts: {
  required: boolean;
  isPlatformAdmin: boolean;
  memberships: Membership[];
  twoFactorEnabled: boolean;
  isProvider?: boolean;
}): boolean {
  return opts.required && !opts.twoFactorEnabled && isPrivileged(opts.isPlatformAdmin, opts.memberships, opts.isProvider);
}

export function hasAnyRole(roles: Set<Role>, allowed: Role[]): boolean {
  return allowed.some((r) => roles.has(r));
}
