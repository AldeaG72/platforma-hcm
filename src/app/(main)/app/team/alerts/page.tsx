import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo } from "@/lib/dates";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { pendingForManager, teamAlerts } from "@/server/leave";
import { todayIso } from "@/server/personnel";

export const metadata = { title: "Alertele echipei" };

export default async function TeamAlertsPage() {
  const viewer = await requireCompanyRole(["manager"]);
  const actor = await leaveActorOf(viewer);
  const today = todayIso();
  const [alerts, pending] = await Promise.all([teamAlerts(actor, today), pendingForManager(actor)]);
  return (
    <>
      <PageHeader title="Alerte" description="Ce urmează în echipă în următoarele 45 de zile." />
      {pending.length ? (
        <Card className="mb-4">
          <CardContent className="pt-6 text-sm">
            Aveți <strong>{pending.length}</strong> {pending.length === 1 ? "cerere" : "cereri"} de aprobat.{" "}
            <Link href="/app/team/approvals" className="font-medium text-primary hover:underline">
              Vezi cererile
            </Link>
          </CardContent>
        </Card>
      ) : null}
      {alerts.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Nicio perioadă de probă sau contract pe durată determinată nu se încheie în următoarele 45 de zile.</CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Persoana</TableHead>
                <TableHead>Ce se întâmplă</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {alerts.map((a, i) => (
                <TableRow key={i}>
                  <TableCell className="whitespace-nowrap">{formatRo(a.date)}</TableCell>
                  <TableCell className="font-medium">{a.name}</TableCell>
                  <TableCell>
                    <Badge variant={a.kind === "probation" ? "warning" : "secondary"}>{a.text}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}
