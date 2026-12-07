import { payrollActorForRoute } from "@/lib/route-auth";
import { payrollFileDownload } from "@/server/payroll-routes";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return payrollFileDownload(await payrollActorForRoute(), id);
}
