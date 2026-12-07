import { hasAnyRole } from "@/lib/access";
import { getViewer } from "@/lib/viewer";
import { buildWorkbook, exportFileName } from "@/server/import-excel";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** All employees in the import layout (SPEC §6.1 pct. 5). HR only. */
export async function GET() {
  const viewer = await getViewer();
  if (!viewer || viewer.needsSecondFactor || !viewer.activeCompany) return new Response("Neautorizat", { status: 401 });
  if (!hasAnyRole(new Set(viewer.activeCompany.roles), ["hr"])) return new Response("Acces interzis", { status: 403 });
  const body = await buildWorkbook(viewer.activeCompany.companyId, { withData: true });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": XLSX,
      "Content-Disposition": `attachment; filename="${exportFileName("angajati")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
