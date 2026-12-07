import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { withContext } from "@/db/context";
import { company, companyUserRole, contract, person } from "@/db/schema";
import {
  effectiveRoles,
  hasAnyRole,
  mustSetUpSecondFactor,
  pickActiveCompany,
  type Membership,
  type Role,
} from "./access";
import type { AuditActor } from "./audit";
import { auth } from "./auth";
import { providerOfUser, providerServes } from "@/server/providers";

export const ACTIVE_COMPANY_COOKIE = "hcm_company";

export type Viewer = {
  user: { id: string; name: string; email: string; isPlatformAdmin: boolean; twoFactorEnabled: boolean };
  memberships: Membership[];
  activeCompany: Membership | null;
  /** The viewer's person record in the active company (employee account), if linked. */
  personId: string | null;
  roles: Set<Role>;
  /** The payroll provider the user works for (SPEC §2), if any. */
  provider: { id: string; name: string } | null;
  needsSecondFactor: boolean;
};

const secondFactorRequired = () => process.env.REQUIRE_2FA_FOR_PRIVILEGED !== "false";

/** The signed-in user with their companies and roles, or null. Resolved once per request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const result = await auth.api.getSession({ headers: await headers() });
  if (!result) return null;
  const u = result.user as typeof result.user & { status?: string; isPlatformAdmin?: boolean; twoFactorEnabled?: boolean };
  if (u.status !== "active") return null;

  const rows = await withContext({ userId: u.id }, (tx) =>
    tx
      .select({ companyId: company.id, companyName: company.name, isActive: company.isActive, role: companyUserRole.role })
      .from(companyUserRole)
      .innerJoin(company, eq(company.id, companyUserRole.companyId))
      .where(eq(companyUserRole.userId, u.id)),
  );
  const byCompany = new Map<string, Membership>();
  for (const r of rows) {
    if (!r.isActive) continue;
    const m = byCompany.get(r.companyId) ?? { companyId: r.companyId, companyName: r.companyName, roles: [] };
    m.roles.push(r.role);
    byCompany.set(r.companyId, m);
  }
  const memberships = [...byCompany.values()].sort((a, b) => a.companyName.localeCompare(b.companyName, "ro"));
  const remembered = (await cookies()).get(ACTIVE_COMPANY_COOKIE)?.value;
  const picked = pickActiveCompany(memberships, remembered);
  // The employee's person record and the derived "manager" role (SPEC §2:
  // someone is a manager while people report to them through a contract).
  let personId: string | null = null;
  let activeCompany = picked;
  if (picked) {
    const found = await withContext({ companyId: picked.companyId }, async (tx) => {
      const [p] = await tx.select({ id: person.id }).from(person).where(eq(person.userId, u.id)).limit(1);
      if (!p) return null;
      const [sub] = await tx
        .select({ id: contract.id })
        .from(contract)
        .where(and(eq(contract.managerPersonId, p.id), ne(contract.status, "terminated")))
        .limit(1);
      return { id: p.id, manager: Boolean(sub) };
    });
    if (found) {
      personId = found.id;
      if (found.manager && !picked.roles.includes("manager")) activeCompany = { ...picked, roles: [...picked.roles, "manager"] };
    }
  }
  const isPlatformAdmin = Boolean(u.isPlatformAdmin);
  const twoFactorEnabled = Boolean(u.twoFactorEnabled);
  const provider = await providerOfUser(u.id);
  return {
    user: { id: u.id, name: u.name, email: u.email, isPlatformAdmin, twoFactorEnabled },
    memberships,
    activeCompany,
    personId,
    roles: effectiveRoles(isPlatformAdmin, activeCompany, Boolean(provider)),
    provider,
    needsSecondFactor: mustSetUpSecondFactor({
      required: secondFactorRequired(),
      isPlatformAdmin,
      memberships,
      twoFactorEnabled,
      isProvider: Boolean(provider),
    }),
  };
});

/**
 * Signed-in user, or redirect to the login page. Privileged users without a
 * second factor are sent to set one up first (unless `allowMissing2fa`).
 */
export async function requireViewer(opts: { allowMissing2fa?: boolean } = {}): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (viewer.needsSecondFactor && !opts.allowMissing2fa) redirect("/account/security?setup=required");
  return viewer;
}

/** Platform administrator screens and actions. */
export async function requirePlatformAdmin(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!viewer.user.isPlatformAdmin) forbidden();
  return viewer;
}

/** Company screens and actions: requires one of `roles` in the active company. */
export async function requireCompanyRole(roles: Role[]): Promise<Viewer & { companyId: string }> {
  const viewer = await requireViewer();
  if (!viewer.activeCompany || !hasAnyRole(new Set(viewer.activeCompany.roles), roles)) forbidden();
  return { ...viewer, companyId: viewer.activeCompany.companyId };
}

/**
 * Payroll provider screens for one client company: the user must work for the
 * provider that serves this company (checked on the server on every request).
 */
export async function requireProviderClient(companyId: string): Promise<Viewer & { provider: { id: string; name: string }; companyId: string }> {
  const viewer = await requireViewer();
  if (!viewer.provider || !/^[0-9a-f-]{36}$/i.test(companyId)) forbidden();
  if (!(await providerServes(viewer.user.id, viewer.provider.id, companyId))) forbidden();
  return { ...viewer, provider: viewer.provider, companyId };
}

/** Payroll provider screens without a company (the list of clients). */
export async function requireProvider(): Promise<Viewer & { provider: { id: string; name: string } }> {
  const viewer = await requireViewer();
  if (!viewer.provider) forbidden();
  return { ...viewer, provider: viewer.provider };
}

/** Who acts, for the leave services (src/server/leave.ts). */
export async function leaveActorOf(viewer: Viewer & { companyId: string }) {
  return { audit: await auditActor(viewer), companyId: viewer.companyId, personId: viewer.personId, isHr: viewer.activeCompany?.roles.includes("hr") ?? false };
}

/** Who did it, for the audit log. */
export async function auditActor(viewer: Viewer): Promise<AuditActor> {
  const h = await headers();
  return {
    userId: viewer.user.id,
    name: viewer.user.name,
    ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: h.get("user-agent"),
  };
}
