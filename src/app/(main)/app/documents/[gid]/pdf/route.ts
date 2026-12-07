import { fileResponse } from "@/lib/route-auth";
import { docxToPdf } from "@/server/hr-documents";
import { renderForRoute } from "../output";

export async function GET(_req: Request, ctx: { params: Promise<{ gid: string }> }) {
  const out = await renderForRoute((await ctx.params).gid, true);
  if (out instanceof Response) return out;
  const pdf = await docxToPdf(out.bytes);
  if (!pdf) {
    return new Response("Conversia în PDF nu este disponibilă pe acest server. Folosiți „Printează” și alegeți „Salvează ca PDF”.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return fileResponse(pdf, "application/pdf", out.fileName.replace(/\.docx$/, ".pdf"));
}
