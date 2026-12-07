import Link from "next/link";
import { LeaveRequestForm } from "@/components/leave/leave-form";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/input";
import { requireCompanyRole } from "@/lib/viewer";
import { requestFormData } from "@/server/leave";
import { listEmployees, todayIso } from "@/server/personnel";

export const metadata = { title: "Înregistrează concediu" };

/** HR enters a leave for an employee (paper request, medical certificate brought in person). */
export default async function NewLeavePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const sp = await searchParams;
  const today = todayIso();
  const employees = await listEmployees(viewer.companyId, { status: "active" });
  const selected = employees.find((e) => e.personId === sp.person);
  const data = selected ? await requestFormData(viewer.companyId, selected.personId, today) : null;
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Înregistrează concediu"
        description="Pentru o cerere pe hârtie sau un certificat medical adus la HR. Concediul se înregistrează ca aprobat."
        actions={
          <Link href="/app/leave" className="text-sm text-muted-foreground hover:underline">
            ← Concedii
          </Link>
        }
      />
      <Card className="mb-6">
        <CardContent className="pt-6">
          <form className="flex flex-wrap items-end gap-2" action="/app/leave/new">
            <label className="grid flex-1 gap-1.5 text-sm font-medium" htmlFor="person">
              Angajatul
              <NativeSelect id="person" name="person" defaultValue={selected?.personId ?? ""} required>
                <option value="">— alegeți —</option>
                {employees.map((e) => (
                  <option key={e.personId} value={e.personId}>
                    {e.name}
                    {e.contracts[0] ? ` (marca ${e.contracts.map((c) => c.employeeNo).join(", ")})` : ""}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <button className={buttonVariants({ variant: "outline" })}>Alege</button>
          </form>
        </CardContent>
      </Card>
      {data && selected ? (
        <Card>
          <CardContent className="pt-6">
            <h2 className="mb-4 font-medium">{selected.name}</h2>
            <LeaveRequestForm key={selected.personId} data={data} byHr today={today} defaultType={sp.type} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
