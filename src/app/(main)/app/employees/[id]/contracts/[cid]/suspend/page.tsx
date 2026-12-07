import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { fullName } from "@/lib/personnel-labels";
import { requireCompanyRole } from "@/lib/viewer";
import { loadContract } from "../../../contract-page";
import { SuspendForm } from "./suspend-form";

export default async function SuspendPage({ params }: { params: Promise<{ id: string; cid: string }> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const { id, cid } = await params;
  const { employee, contract } = await loadContract(viewer.companyId, id, cid);
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Suspendare contract"
        description={
          <>
            <Link href={`/app/employees/${id}?tab=contract&c=${cid}`} className="underline">
              {fullName(employee.person)}
            </Link>{" "}
            · contract nr. {contract.number}, marca {contract.employeeNo}
          </>
        }
      />
      {contract.status === "terminated" ? (
        <Alert variant="destructive">Contractul este încetat.</Alert>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <SuspendForm personId={id} contractId={cid} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
