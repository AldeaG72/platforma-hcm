import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { fullName } from "@/lib/personnel-labels";
import { requireCompanyRole } from "@/lib/viewer";
import { getEmployee, getLookups } from "@/server/personnel";
import { NewContractForm } from "../../../forms";
import { contractOptions } from "../../../options";

export default async function NewContractPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [employee, lookups] = await Promise.all([getEmployee(viewer.companyId, id), getLookups(viewer.companyId)]);
  if (!employee) notFound();
  const active = employee.contracts.filter((c) => c.status !== "terminated");
  return (
    <div className="max-w-5xl">
      <PageHeader
        title={`Contract nou – ${fullName(employee.person)}`}
        description={
          active.length
            ? `Persoana are deja ${active.length === 1 ? "un contract activ" : `${active.length} contracte active`}: noul contract va fi un cumul de funcții, cu marcă, program și salariu proprii.`
            : "Reangajare: noul contract apare după cel încetat, iar istoricul vechi rămâne vizibil."
        }
      />
      <NewContractForm personId={id} options={contractOptions(lookups, { excludePersonId: id })} />
    </div>
  );
}
