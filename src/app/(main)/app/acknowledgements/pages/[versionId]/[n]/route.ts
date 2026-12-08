import { fileResponse } from "@/lib/route-auth";
import { getViewer, leaveActorOf } from "@/lib/viewer";
import { ackPage } from "@/server/acknowledgements";

/** A page image of a document to acknowledge: HR, or an employee it applies to (current version). */
export async function GET(_req: Request, { params }: { params: Promise<{ versionId: string; n: string }> }) {
  const viewer = await getViewer();
  if (!viewer || viewer.needsSecondFactor || !viewer.activeCompany) return new Response("Neautorizat", { status: 401 });
  const { versionId, n } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(versionId) || !/^\d{1,3}$/.test(n)) return new Response("Negăsit", { status: 404 });
  const actor = await leaveActorOf({ ...viewer, companyId: viewer.activeCompany.companyId });
  const png = await ackPage(actor, versionId, Number(n));
  return png ? fileResponse(png, "image/png", `pagina-${Number(n) + 1}.png`, true) : new Response("Negăsit", { status: 404 });
}
