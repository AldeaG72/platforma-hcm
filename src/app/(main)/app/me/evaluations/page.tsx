import { PageHeader } from "@/components/page-header";
import { EvaluationList } from "@/components/performance/evaluation-list";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { myEvaluations } from "@/server/performance";

export const metadata = { title: "Evaluările mele" };

export default async function MyEvaluationsPage() {
  const viewer = await requireCompanyRole(["employee"]);
  const rows = await myEvaluations(await leaveActorOf(viewer));
  return (
    <>
      <PageHeader title="Evaluările mele" description="Autoevaluarea, evaluarea managerului și confirmarea că ați citit-o." />
      <EvaluationList
        items={rows.map((r) => ({ id: r.id, title: r.cycleName, subtitle: r.state === "self" ? "Completați autoevaluarea" : r.state === "acknowledge" ? "Evaluarea este gata de citit" : "Evaluare", dueOn: r.dueOn, open: r.open, state: r.state, overall: r.overall, todo: (r.open && r.state === "self") || r.state === "acknowledge" }))}
        empty="Nu aveți evaluări."
      />
    </>
  );
}
