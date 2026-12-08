import { eq } from "drizzle-orm";
import { withContext } from "@/db/context";
import { company } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { fileResponse, hrForRoute } from "@/lib/route-auth";
import { cycleSheet } from "@/server/performance";
import { todayIso } from "@/server/personnel";
import { reportFileName, toWorkbook } from "@/server/reports";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** One evaluation cycle in Excel. HR only; recorded in the audit log. */
export async function GET(_req: Request, { params }: { params: Promise<{ cycleId: string }> }) {
  const hr = await hrForRoute();
  if (hr instanceof Response) return hr;
  const { cycleId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(cycleId)) return new Response("Negăsit", { status: 404 });
  const actor = { audit: { userId: hr.userId, name: hr.name }, companyId: hr.companyId, personId: null, isHr: true };
  const data = await cycleSheet(actor, cycleId);
  if (!data) return new Response("Negăsit", { status: 404 });
  const today = todayIso();
  const report = { title: `Evaluări - ${data.name}`, subtitle: `generat la ${today.split("-").reverse().join(".")}`, sheets: [data.sheet] };
  const companyName = await withContext({ companyId: hr.companyId }, async (tx) => {
    const [co] = await tx.select({ name: company.name }).from(company).where(eq(company.id, hr.companyId));
    await recordAudit(tx, actor.audit, { companyId: hr.companyId, action: "report.exported", entityType: "report", summary: report.title });
    return co?.name ?? "";
  });
  return fileResponse(await toWorkbook(report, companyName), XLSX, reportFileName(report, today));
}
