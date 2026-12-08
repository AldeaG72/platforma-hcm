import { fileResponse } from "@/lib/route-auth";
import { docxToPdf } from "@/server/hr-documents";
import { renderForRoute } from "../output";

export async function GET(req: Request, ctx: { params: Promise<{ gid: string }> }) {
  const gid = (await ctx.params).gid;
  const out = await renderForRoute(gid, true);
  if (out instanceof Response) return out;
  const pdf = await docxToPdf(out.bytes);
  if (!pdf) {
    // Fără LibreOffice (ex. online): deschidem versiunea de printat, de unde se salvează ca PDF din browser.
    return Response.redirect(new URL(`/app/documents/${gid}/print`, req.url), 303);
  }
  return fileResponse(pdf, "application/pdf", out.fileName.replace(/\.docx$/, ".pdf"));
}
