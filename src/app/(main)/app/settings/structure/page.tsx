import type { Metadata } from "next";
import { requireCompanyRole } from "@/lib/viewer";
import { listStructure } from "@/server/structure";
import { StructureCard } from "./structure-card";

export const metadata: Metadata = { title: "Structura firmei" };

export default async function StructurePage() {
  const viewer = await requireCompanyRole(["hr"]);
  const s = await listStructure(viewer.companyId);
  const departments = s.departments.map((d) => ({ id: d.id, name: d.name, isActive: d.isActive }));
  const deptName = new Map(departments.map((d) => [d.id, d.name]));
  return (
    <div className="grid gap-6">
      <p className="text-sm text-muted-foreground">
        Listele de mai jos se folosesc în fișa angajatului (etapa 2), în pontaj și în rapoarte. Elementele nu se șterg; se
        dezactivează, ca istoricul să rămână corect.
      </p>
      <StructureCard
        kind="work_point"
        title="Puncte de lucru"
        fields={[
          { name: "name", label: "Denumire" },
          { name: "address", label: "Adresă" },
        ]}
        items={s.workPoints.map((w) => ({ id: w.id, isActive: w.isActive, values: { name: w.name, address: w.address } }))}
      />
      <StructureCard
        kind="department"
        title="Departamente"
        fields={[{ name: "name", label: "Denumire" }]}
        items={departments.map((d) => ({ id: d.id, isActive: d.isActive, values: { name: d.name } }))}
      />
      <StructureCard
        kind="team"
        title="Echipe"
        fields={[
          { name: "departmentId", label: "Departament", options: departments.filter((d) => d.isActive) },
          { name: "name", label: "Denumire" },
        ]}
        items={s.teams.map((t) => ({
          id: t.id,
          isActive: t.isActive,
          values: { departmentId: t.departmentId, name: t.name },
          display: { departmentId: deptName.get(t.departmentId) ?? "—" },
        }))}
        emptyHint={departments.length === 0 ? "Adăugați mai întâi un departament." : undefined}
      />
      <StructureCard
        kind="cost_center"
        title="Centre de cost"
        fields={[
          { name: "code", label: "Cod" },
          { name: "name", label: "Denumire" },
        ]}
        items={s.costCenters.map((c) => ({ id: c.id, isActive: c.isActive, values: { code: c.code, name: c.name } }))}
      />
    </div>
  );
}
