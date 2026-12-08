import { eq } from "drizzle-orm";
import { withContext } from "@/db/context";
import { company } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { PERIOD_LABELS, WIDGET_KEYS, widgetDef, type DashboardPeriod, type WidgetKey } from "@/lib/dashboard";
import { fileResponse, hrForRoute } from "@/lib/route-auth";
import { widgetData } from "@/server/dashboard";
import { todayIso } from "@/server/personnel";
import { reportFileName, toWorkbook } from "@/server/reports";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The data behind one dashboard element, in Excel (SPEC §6.16). HR only; recorded in the audit log. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const hr = await hrForRoute();
  if (hr instanceof Response) return hr;
  const { key } = await params;
  if (!WIDGET_KEYS.includes(key as WidgetKey)) return new Response("Element necunoscut", { status: 400 });
  const p = new URL(req.url).searchParams.get("period");
  const period: DashboardPeriod = p === "month" || p === "last12" ? p : "year";
  const today = todayIso();
  const actor = { audit: { userId: hr.userId, name: hr.name }, companyId: hr.companyId, personId: null, isHr: true };
  const def = widgetDef(key as WidgetKey);
  const data = await widgetData(actor, def.key, period, today);
  const report = { title: `Panou HR - ${def.title}`, subtitle: `${PERIOD_LABELS[period]} · generat la ${today.split("-").reverse().join(".")}`, sheets: [data.sheet] };
  const companyName = await withContext({ companyId: hr.companyId }, async (tx) => {
    const [co] = await tx.select({ name: company.name }).from(company).where(eq(company.id, hr.companyId));
    await recordAudit(tx, actor.audit, { companyId: hr.companyId, action: "report.exported", entityType: "report", summary: `${report.title} (${report.subtitle})` });
    return co?.name ?? "";
  });
  return fileResponse(await toWorkbook(report, companyName), XLSX, reportFileName(report, today));
}
