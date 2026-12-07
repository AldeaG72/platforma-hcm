import { fileResponse, hrForRoute } from "@/lib/route-auth";
import { variablesTemplate } from "@/server/variables";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The Excel template for monthly variables (SPEC §12.2). HR only. */
export async function GET() {
  const hr = await hrForRoute();
  if (hr instanceof Response) return hr;
  const bytes = await variablesTemplate({ audit: { userId: hr.userId, name: hr.name }, companyId: hr.companyId, personId: null, isHr: true });
  return fileResponse(bytes, XLSX, "Model_variabile.xlsx");
}
