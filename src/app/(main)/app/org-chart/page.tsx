import { PageHeader } from "@/components/page-header";
import { requireCompanyRole } from "@/lib/viewer";
import { orgChartPeople } from "@/server/personnel";
import { OrgChart } from "./org-chart";

export default async function OrgChartPage() {
  // Stage 2: HR only. Employees see it (without private data) once their accounts exist (stage 4).
  const viewer = await requireCompanyRole(["hr"]);
  const people = await orgChartPeople(viewer.companyId);
  return (
    <div className="max-w-7xl">
      <PageHeader title="Organigramă" description="Construită automat din managerul, departamentul și echipa din contractele active." />
      {people.length ? (
        <OrgChart
          canOpen
          people={people.map((p) => ({
            personId: p.personId,
            managerPersonId: p.managerPersonId,
            name: p.name,
            jobTitle: p.jobTitle,
            otherJobs: p.otherJobs,
            department: p.department,
            team: p.team,
            workPoint: p.workPoint,
            costCenter: p.costCenter,
            workEmail: p.workEmail,
            workPhone: p.workPhone,
            startDate: p.startDate,
          }))}
        />
      ) : (
        <p className="text-sm text-muted-foreground">Nu există încă angajați activi.</p>
      )}
    </div>
  );
}
