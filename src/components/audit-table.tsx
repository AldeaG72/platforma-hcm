import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { actionLabel, fieldLabel, formatValue } from "@/lib/audit-labels";
import type { FieldChanges } from "@/db/schema";

type Row = {
  id: number;
  createdAt: Date;
  actorName: string | null;
  action: string;
  summary: string | null;
  entityId: string | null;
  changes: FieldChanges | null;
  ipAddress: string | null;
  companyName: string | null;
};

const dateTime = new Intl.DateTimeFormat("ro-RO", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: "Europe/Bucharest",
});

export function AuditTable({
  rows,
  page,
  pages,
  baseHref,
  showCompany,
}: {
  rows: Row[];
  page: number;
  pages: number;
  baseHref: string;
  showCompany?: boolean;
}) {
  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Data și ora</TableHead>
            <TableHead>Cine</TableHead>
            {showCompany ? <TableHead>Firma</TableHead> : null}
            <TableHead>Acțiune</TableHead>
            <TableHead>Detalii (valoare veche → nouă)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={showCompany ? 5 : 4} className="py-8 text-center text-muted-foreground">
                Nicio înregistrare.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((r) => (
              <TableRow key={r.id} className="align-top">
                <TableCell className="whitespace-nowrap">{dateTime.format(r.createdAt)}</TableCell>
                <TableCell>
                  {r.actorName ?? (r.action.startsWith("auth.") ? r.entityId : "—")}
                  {r.ipAddress ? <div className="text-xs text-muted-foreground">{r.ipAddress}</div> : null}
                </TableCell>
                {showCompany ? <TableCell>{r.companyName ?? "—"}</TableCell> : null}
                <TableCell>
                  <div className="font-medium">{actionLabel(r.action)}</div>
                  {r.summary ? <div className="text-xs text-muted-foreground">{r.summary}</div> : null}
                </TableCell>
                <TableCell>
                  {r.changes ? (
                    <ul className="grid gap-0.5 text-xs">
                      {Object.entries(r.changes).map(([field, c]) => (
                        <li key={field}>
                          <span className="font-medium">{fieldLabel(field)}:</span> {formatValue(c.old)} → {formatValue(c.new)}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      {pages > 1 ? (
        <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
          <span className="text-muted-foreground">
            Pagina {page} din {pages}
          </span>
          <div className="flex gap-3">
            {page > 1 ? <Link href={`${baseHref}?page=${page - 1}`} className="text-primary hover:underline">← Înapoi</Link> : null}
            {page < pages ? <Link href={`${baseHref}?page=${page + 1}`} className="text-primary hover:underline">Înainte →</Link> : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
