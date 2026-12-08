import { fileResponse } from "@/lib/route-auth";
import { getViewer, leaveActorOf } from "@/lib/viewer";
import { ackPdf } from "@/server/acknowledgements";
import { AccessError } from "@/server/leave";

/** The original PDF of a version (HR). ?v=<versionId> */
export async function GET(req: Request) {
  const viewer = await getViewer();
  if (!viewer || viewer.needsSecondFactor || !viewer.activeCompany) return new Response("Neautorizat", { status: 401 });
  const v = new URL(req.url).searchParams.get("v") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(v)) return new Response("Negăsit", { status: 404 });
  try {
    const res = await ackPdf(await leaveActorOf({ ...viewer, companyId: viewer.activeCompany.companyId }), v);
    return res ? fileResponse(res.bytes, "application/pdf", res.fileName, true) : new Response("Negăsit", { status: 404 });
  } catch (err) {
    if (err instanceof AccessError) return new Response("Acces interzis", { status: 403 });
    throw err;
  }
}
