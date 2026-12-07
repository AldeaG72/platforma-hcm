import { getViewer, leaveActorOf } from "@/lib/viewer";
import { exportMyData } from "@/server/self-service";

/** GDPR: the employee downloads all their data as JSON (art. 15 and 20). */
export async function GET() {
  const viewer = await getViewer();
  if (!viewer || viewer.needsSecondFactor || !viewer.activeCompany || !viewer.personId) return new Response("Neautorizat", { status: 401 });
  const actor = await leaveActorOf({ ...viewer, companyId: viewer.activeCompany.companyId });
  const data = await exportMyData(actor);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="datele-mele-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
