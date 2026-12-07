import "server-only";
import { hasAnyRole } from "@/lib/access";
import { auditActor, getViewer } from "@/lib/viewer";
import type { PayrollActor } from "@/server/payroll";
import { providerServes } from "@/server/providers";

/** Route handlers (downloads): signed-in HR user of the active company, second factor done. */
export async function hrForRoute(): Promise<{ companyId: string; userId: string; name: string } | Response> {
  const viewer = await getViewer();
  if (!viewer || viewer.needsSecondFactor || !viewer.activeCompany) return new Response("Neautorizat", { status: 401 });
  if (!hasAnyRole(new Set(viewer.activeCompany.roles), ["hr"])) return new Response("Acces interzis", { status: 403 });
  return { companyId: viewer.activeCompany.companyId, userId: viewer.user.id, name: viewer.user.name };
}

export function fileResponse(bytes: Buffer | Uint8Array, mime: string, fileName: string, inline = false) {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(bytes.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Payroll downloads: HR of the active company (no companyId), or a payroll
 * provider user whose provider serves the given company. Second factor required.
 */
export async function payrollActorForRoute(companyId?: string): Promise<PayrollActor | Response> {
  const viewer = await getViewer();
  if (!viewer || viewer.needsSecondFactor) return new Response("Neautorizat", { status: 401 });
  const audit = await auditActor(viewer);
  if (companyId === undefined) {
    if (!viewer.activeCompany || !hasAnyRole(new Set(viewer.activeCompany.roles), ["hr"])) return new Response("Acces interzis", { status: 403 });
    return { audit, companyId: viewer.activeCompany.companyId, role: "hr" };
  }
  if (!viewer.provider || !/^[0-9a-f-]{36}$/i.test(companyId) || !(await providerServes(viewer.user.id, viewer.provider.id, companyId))) return new Response("Acces interzis", { status: 403 });
  return { audit, companyId, role: "provider" };
}
