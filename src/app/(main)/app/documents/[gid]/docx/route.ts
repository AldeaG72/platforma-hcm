import { fileResponse } from "@/lib/route-auth";
import { renderForRoute } from "../output";

export async function GET(_req: Request, ctx: { params: Promise<{ gid: string }> }) {
  const out = await renderForRoute((await ctx.params).gid, true);
  if (out instanceof Response) return out;
  return fileResponse(out.bytes, out.mime, out.fileName);
}
