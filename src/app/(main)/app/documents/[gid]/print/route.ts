import { docxToHtml } from "@/server/hr-documents";
import { renderForRoute } from "../output";

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// Printable page: the document as HTML, opening the browser's print dialog.
export async function GET(_req: Request, ctx: { params: Promise<{ gid: string }> }) {
  const out = await renderForRoute((await ctx.params).gid, true);
  if (out instanceof Response) return out;
  const body = await docxToHtml(out.bytes);
  const html = `<!doctype html><html lang="ro"><head><meta charset="utf-8"><title>${escape(out.title)}</title>
<style>
  @page { size: A4; margin: 2cm; }
  body { font-family: "Times New Roman", serif; font-size: 12pt; line-height: 1.4; max-width: 17cm; margin: 0 auto; color: #000; }
  p { margin: 0 0 6pt; } table { border-collapse: collapse; width: 100%; } td, th { border: 1px solid #999; padding: 4pt; vertical-align: top; }
</style></head><body>${body}<script>window.addEventListener("load",function(){window.print();});</script></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
}
