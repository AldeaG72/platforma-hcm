import { PageHeader } from "@/components/page-header";
import { EvaluationList } from "@/components/performance/evaluation-list";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { toEvaluate } from "@/server/performance";

export const metadata = { title: "Evaluările echipei" };

export default async function TeamEvaluationsPage() {
  const viewer = await requireCompanyRole(["manager"]);
  const rows = await toEvaluate(await leaveActorOf(viewer));
  return (
    <>
      <PageHeader title="Evaluările echipei" description="Persoanele pe care le evaluați. Vedeți autoevaluarea după ce o trimit." />
      <EvaluationList
        items={rows.map((r) => ({ id: r.id, title: r.name, subtitle: `${r.jobTitle} · ${r.cycleName}`, dueOn: r.dueOn, open: r.open, state: r.state, overall: r.overall, todo: r.open && (r.state === "self" || r.state === "manager") }))}
        empty="Nu aveți evaluări de completat."
      />
    </>
  );
}
