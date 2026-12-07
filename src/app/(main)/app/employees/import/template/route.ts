import { hasAnyRole } from "@/lib/access";
import { getViewer } from "@/lib/viewer";
import { buildWorkbook } from "@/server/import-excel";

/** Empty import file with drop-down lists from the company's settings and an example row. */
export async function GET() {
  const viewer = await getViewer();
  if (!viewer || viewer.needsSecondFactor || !viewer.activeCompany) return new Response("Neautorizat", { status: 401 });
  if (!hasAnyRole(new Set(viewer.activeCompany.roles), ["hr"])) return new Response("Acces interzis", { status: 403 });
  const body = await buildWorkbook(viewer.activeCompany.companyId, { withData: false });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="model-import-angajati.xlsx"',
      "Cache-Control": "private, no-store",
    },
  });
}
