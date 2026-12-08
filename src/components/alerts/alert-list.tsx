import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ALERT_KIND_LABELS, type Alert, type AlertSeverity } from "@/lib/alerts";
import { formatRo } from "@/lib/dates";

const SEVERITY: Record<AlertSeverity, { label: string; variant: "destructive" | "warning" | "secondary" }> = {
  danger: { label: "Depășit", variant: "destructive" },
  warning: { label: "Urgent", variant: "warning" },
  info: { label: "În curând", variant: "secondary" },
};

/** Table of alerts (SPEC §6.20), shared by HR and managers. */
export function AlertList({ alerts, empty }: { alerts: Alert[]; empty: string }) {
  if (!alerts.length)
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">{empty}</CardContent>
      </Card>
    );
  return (
    <Card>
      <CardContent className="overflow-x-auto pt-6">
        <Table data-testid="alerts">
          <TableHeader>
            <TableRow>
              <TableHead>Nivel</TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Persoana</TableHead>
              <TableHead>Ce trebuie făcut</TableHead>
              <TableHead>Tip</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {alerts.map((a, i) => (
              <TableRow key={i}>
                <TableCell>
                  <Badge variant={SEVERITY[a.severity].variant} className="whitespace-nowrap">{SEVERITY[a.severity].label}</Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">{a.date ? formatRo(a.date) : "—"}</TableCell>
                <TableCell className="font-medium">{a.name}</TableCell>
                <TableCell>
                  <Link href={a.href} className="hover:underline">
                    {a.text}
                  </Link>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{ALERT_KIND_LABELS[a.kind]}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
