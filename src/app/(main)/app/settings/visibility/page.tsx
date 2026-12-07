import { fullName } from "@/lib/personnel-labels";
import { requireCompanyRole } from "@/lib/viewer";
import { getManagerVisibility } from "@/server/leave";
import { VisibilityForm } from "./form";

export const metadata = { title: "Vizibilitate manageri" };

/** Which sensitive fields managers see about their people (SPEC §2.3). */
export default async function VisibilityPage() {
  const viewer = await requireCompanyRole(["hr"]);
  const { companyRule, exceptions, managers } = await getManagerVisibility(viewer.companyId);
  const name = (id: string | null) => {
    const m = managers.find((x) => x.id === id);
    return m ? fullName(m) : "Manager";
  };
  return (
    <div className="grid gap-6">
      <p className="text-sm text-muted-foreground">
        Managerii văd implicit doar numele, funcția, departamentul, datele de contact de serviciu și absențele echipei. Datele de mai jos sunt ascunse până când le permiteți. Concediile medicale apar la manager doar ca „absent”, fără
        diagnostic sau cod.
      </p>
      <VisibilityForm title="Regula firmei (toți managerii)" managerPersonId={null} fields={companyRule} />
      {exceptions.map((e) => (
        <VisibilityForm key={e.id} title={`Excepție: ${name(e.managerPersonId)}`} managerPersonId={e.managerPersonId} fields={e.fields} removable />
      ))}
      <VisibilityForm
        title="Excepție nouă pentru un manager"
        managerPersonId=""
        fields={{}}
        managers={managers.filter((m) => !exceptions.some((e) => e.managerPersonId === m.id)).map((m) => ({ value: m.id, label: fullName(m) }))}
      />
    </div>
  );
}
