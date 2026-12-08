import { fileResponse, hrForRoute } from "@/lib/route-auth";
import { exportCompany } from "@/server/company-export";

/** Full company export (SPEC §6.21): ZIP with the import-structure Excel and every employee document. HR only; audited. */
export async function GET() {
  const hr = await hrForRoute();
  if (hr instanceof Response) return hr;
  const res = await exportCompany({ audit: { userId: hr.userId, name: hr.name }, companyId: hr.companyId, personId: null, isHr: true });
  return fileResponse(res.bytes, "application/zip", res.fileName);
}
