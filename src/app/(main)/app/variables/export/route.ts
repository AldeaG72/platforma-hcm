import { fileResponse, hrForRoute } from "@/lib/route-auth";
import { isValidMonth } from "@/lib/timesheet";
import { variablesWorkbook } from "@/server/variables";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The month's variables for the payroll provider. HR only. */
export async function GET(req: Request) {
  const hr = await hrForRoute();
  if (hr instanceof Response) return hr;
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!isValidMonth(month)) return new Response("Cerere invalidă", { status: 400 });
  const bytes = await variablesWorkbook({ audit: { userId: hr.userId, name: hr.name }, companyId: hr.companyId, personId: null, isHr: true }, month);
  return fileResponse(bytes, XLSX, `Variabile_${month}.xlsx`);
}
