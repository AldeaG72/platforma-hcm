import { getViewer } from "@/lib/viewer";
import { hasAnyRole } from "@/lib/access";
import { readDocument, verifyFileSignature } from "@/server/documents";
import { employeeMayRead } from "@/server/self-service";

// Private file download: signed short-lived link + signed-in user of the
// document's company: HR, or the employee for their own signed documents and
// leave attachments. Both are checked; the database query is also limited by RLS.
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  const viewer = await getViewer();
  const notFound = () => new Response("Documentul nu există sau linkul a expirat.", { status: 404 });
  if (!viewer || viewer.needsSecondFactor || !viewer.activeCompany) return new Response("Neautorizat", { status: 401 });
  const isHr = hasAnyRole(new Set(viewer.activeCompany.roles), ["hr"]);
  if (!isHr && !viewer.personId) return new Response("Acces interzis", { status: 403 });
  if (!/^[0-9a-f-]{36}$/.test(id) || !verifyFileSignature(id, viewer.user.id, url.searchParams.get("exp"), url.searchParams.get("sig"))) {
    return notFound();
  }
  if (!isHr) {
    const actor = { audit: { userId: viewer.user.id, name: viewer.user.name }, companyId: viewer.activeCompany.companyId, personId: viewer.personId, isHr: false };
    if (!(await employeeMayRead(actor, id))) return notFound();
  }
  const result = await readDocument(viewer.activeCompany.companyId, id);
  if (!result) return notFound();
  const inline = url.searchParams.get("view") === "1" && result.doc.mimeType !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return new Response(new Uint8Array(result.bytes), {
    headers: {
      "Content-Type": result.doc.mimeType,
      "Content-Length": String(result.bytes.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(result.doc.fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
