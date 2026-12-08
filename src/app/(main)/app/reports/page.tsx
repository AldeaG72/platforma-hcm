import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { REPORTS, type ReportParamKind } from "@/lib/reports";
import { requireCompanyRole } from "@/lib/viewer";
import { todayIso } from "@/server/personnel";

export const metadata = { title: "Rapoarte" };

function Params({ kind, id, today }: { kind: ReportParamKind; id: string; today: string }) {
  const year = today.slice(0, 4);
  const field = (name: string, label: string, props: React.ComponentProps<"input">) => (
    <div className="grid gap-1">
      <Label htmlFor={`${id}-${name}`}>{label}</Label>
      <Input id={`${id}-${name}`} name={name} required {...props} />
    </div>
  );
  switch (kind) {
    case "date":
      return field("date", "La data", { type: "date", defaultValue: today });
    case "period":
      return (
        <div className="grid grid-cols-2 gap-2">
          {field("from", "De la", { type: "date", defaultValue: `${year}-01-01` })}
          {field("to", "Până la", { type: "date", defaultValue: today })}
        </div>
      );
    case "year":
      return field("year", "Anul", { type: "number", min: 2000, max: Number(year) + 1, defaultValue: year });
    case "month":
      return field("month", "Luna", { type: "month", defaultValue: today.slice(0, 7) });
    case "horizon":
      return field("horizon", "Următoarele (zile)", { type: "number", min: 1, max: 730, defaultValue: 90 });
    default:
      return null;
  }
}

/** Excel reports for HR (SPEC §6.17). Each export is recorded in the audit log. */
export default async function ReportsPage() {
  await requireCompanyRole(["hr"]);
  const today = todayIso();
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader title="Rapoarte" description="Alegeți perioada și descărcați raportul în Excel. Fiecare export este înregistrat în jurnal (cine, ce și când)." />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {REPORTS.map((r) => (
          <Card key={r.key} data-testid={`report-${r.key}`}>
            <CardHeader>
              <CardTitle className="text-base">{r.title}</CardTitle>
              <CardDescription>{r.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <form method="get" action={`/app/reports/${r.key}`} className="grid gap-3">
                <Params kind={r.params} id={r.key} today={today} />
                <Button type="submit" variant="outline" className="justify-self-start">
                  Descarcă Excel
                </Button>
              </form>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
