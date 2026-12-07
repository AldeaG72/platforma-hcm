import { payrollActorForRoute } from "@/lib/route-auth";
import { payrollDownload } from "@/server/payroll-routes";

export async function GET(req: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params;
  return payrollDownload(await payrollActorForRoute(companyId), "statement", req);
}
