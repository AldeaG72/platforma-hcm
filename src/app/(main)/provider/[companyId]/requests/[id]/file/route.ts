import { payrollActorForRoute } from "@/lib/route-auth";
import { requestFileDownload } from "@/server/payroll-routes";

export async function GET(_req: Request, { params }: { params: Promise<{ companyId: string; id: string }> }) {
  const { companyId, id } = await params;
  return requestFileDownload(await payrollActorForRoute(companyId), id);
}
