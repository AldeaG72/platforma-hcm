import { payrollActorForRoute } from "@/lib/route-auth";
import { requestFileDownload } from "@/server/payroll-routes";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return requestFileDownload(await payrollActorForRoute(), id);
}
