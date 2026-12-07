import { headers } from "next/headers";
import { fileResponse, hrForRoute } from "@/lib/route-auth";
import { isValidMonth } from "@/lib/timesheet";
import { bonusDecision } from "@/server/variables";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** The bonus decision of the month (Word), from the variables marked for it. HR only. */
export async function GET(req: Request) {
  const hr = await hrForRoute();
  if (hr instanceof Response) return hr;
  const url = new URL(req.url);
  const month = url.searchParams.get("month") ?? "";
  if (!isValidMonth(month)) return new Response("Cerere invalidă", { status: 400 });
  const h = await headers();
  const res = await bonusDecision(
    { audit: { userId: hr.userId, name: hr.name, ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, userAgent: h.get("user-agent") }, companyId: hr.companyId, personId: null, isHr: true },
    month,
    { nr_decizie: url.searchParams.get("nr") ?? "", data_decizie: url.searchParams.get("data") ?? "" },
  );
  if (!res.ok) {
    const message = res.message ?? Object.values(res.fieldErrors).flat()[0] ?? "Decizia nu a putut fi generată.";
    return Response.redirect(new URL(`/app/variables?month=${month}&decisionError=${encodeURIComponent(message)}#decizie`, url), 303);
  }
  return fileResponse(res.bytes, DOCX, res.fileName);
}
