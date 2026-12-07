import { payrollActorForRoute } from "@/lib/route-auth";
import { payrollDownload } from "@/server/payroll-routes";

export async function GET(req: Request) {
  return payrollDownload(await payrollActorForRoute(), "statement", req);
}
