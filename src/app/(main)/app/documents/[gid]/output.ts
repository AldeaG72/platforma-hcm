import "server-only";
import { hrForRoute } from "@/lib/route-auth";
import { renderGenerated } from "@/server/hr-documents";

/** Shared by the download routes: HR of the same company, valid id, rebuilt file. */
export async function renderForRoute(gid: string, markDownloaded: boolean) {
  const hr = await hrForRoute();
  if (hr instanceof Response) return hr;
  if (!/^[0-9a-f-]{36}$/.test(gid)) return new Response("Documentul nu există.", { status: 404 });
  const out = await renderGenerated({ userId: hr.userId, name: hr.name }, hr.companyId, gid, { markDownloaded });
  if (!out) return new Response("Documentul nu există.", { status: 404 });
  return out;
}
