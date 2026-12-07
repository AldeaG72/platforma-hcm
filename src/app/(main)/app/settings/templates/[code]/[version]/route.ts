import { fileResponse, hrForRoute } from "@/lib/route-auth";
import { templateFile } from "@/server/hr-documents";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export async function GET(_req: Request, ctx: { params: Promise<{ code: string; version: string }> }) {
  const hr = await hrForRoute();
  if (hr instanceof Response) return hr;
  const { code, version } = await ctx.params;
  if (!/^\d{1,4}$/.test(version)) return new Response("Nu există.", { status: 404 });
  const file = await templateFile(hr.companyId, code, Number(version));
  if (!file) return new Response("Nu există.", { status: 404 });
  return fileResponse(file.bytes, DOCX, file.fileName);
}
