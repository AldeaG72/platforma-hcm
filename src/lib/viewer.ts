import "server-only";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { withContext } from "@/db/context";
import { company, companyUserRole } from "@/db/schema";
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

export const ACTIVE_COMPANY_COOKIE = "hcm_company";

export type Viewer = {
  user: { id: string; name: string; email: string; isPlatformAdmin: boolean; twoFactorEnabled: boolean };
  memberships: Membership[];
  activeCompany: Membership | null;
  roles: Set<Role>;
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
  const activeCompany = pickActiveCompany(memberships, remembered);
  const isPlatformAdmin = Boolean(u.isPlatformAdmin);
  const twoFactorEnabled = Boolean(u.twoFactorEnabled);
  return {
    user: { id: u.id, name: u.name, email: u.email, isPlatformAdmin, twoFactorEnabled },
    memberships,
    activeCompany,
    roles: effectiveRoles(isPlatformAdmin, activeCompany),
    needsSecondFactor: mustSetUpSecondFactor({
      required: secondFactorRequired(),
      isPlatformAdmin,
      memberships,
      twoFactorEnabled,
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
