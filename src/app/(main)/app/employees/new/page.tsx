import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requireCompanyRole } from "@/lib/viewer";
import { getLookups } from "@/server/personnel";
import { NewEmployeeForm } from "../forms";
import { contractOptions } from "../options";

export default async function NewEmployeePage() {
  const viewer = await requireCompanyRole(["hr"]);
  const lookups = await getLookups(viewer.companyId);
  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Angajat nou"
        description={
          <>
            Datele personale și primul contract. Pentru mai mulți angajați deodată folosiți{" "}
            <Link href="/app/employees/import" className="underline">
              importul din Excel
            </Link>
            .
          </>
        }
      />
      <NewEmployeeForm options={contractOptions(lookups)} />
    </div>
  );
}
