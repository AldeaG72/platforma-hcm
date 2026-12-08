import { fileResponse, hrForRoute } from "@/lib/route-auth";
import { parseReportParams } from "@/lib/reports";
import { todayIso } from "@/server/personnel";
import { exportReport } from "@/server/reports";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Excel report (SPEC §6.17). HR only; every export is recorded in the audit log. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const hr = await hrForRoute();
  if (hr instanceof Response) return hr;
  const { key } = await params;
  const today = todayIso();
  const parsed = parseReportParams(key, new URL(req.url).searchParams, today);
  if (!parsed.ok) return new Response(parsed.message, { status: 400 });
  const { bytes, fileName } = await exportReport({ audit: { userId: hr.userId, name: hr.name }, companyId: hr.companyId, personId: null, isHr: true }, parsed.key, parsed.params, today);
  return fileResponse(bytes, XLSX, fileName);
}
