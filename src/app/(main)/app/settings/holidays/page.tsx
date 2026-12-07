import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo, weekday, weekdayRo } from "@/lib/dates";
import { legalHolidays } from "@/lib/holidays";
import { requireCompanyRole } from "@/lib/viewer";
import { listCompanyHolidays } from "@/server/holidays";
import { deleteHolidayOverrideAction } from "../actions";
import { OverrideForm } from "./override-form";

export const metadata: Metadata = { title: "Sărbători legale" };

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const current = new Date().getFullYear();
  const requested = Number((await searchParams).year);
  const year = requested >= 2018 && requested <= 2099 ? requested : current;
  const { holidays, overrides } = await listCompanyHolidays(viewer.companyId, year);
  const legal = legalHolidays(year);
  const workdayCount = holidays.filter((h) => ![0, 6].includes(weekday(h.date))).length;

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Calendarul anului {year}</CardTitle>
              <CardDescription>
                Calculat automat după Codul muncii, art. 139 (inclusiv Paștele și Rusaliile ortodoxe). {holidays.length} zile,
                din care {workdayCount} cad în zile lucrătoare (luni–vineri).
              </CardDescription>
            </div>
            <div className="flex gap-3 text-sm">
              <Link href={`?year=${year - 1}`} className="text-primary hover:underline">← {year - 1}</Link>
              {year !== current ? <Link href="?" className="text-primary hover:underline">Anul curent</Link> : null}
              <Link href={`?year=${year + 1}`} className="text-primary hover:underline">{year + 1} →</Link>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Ziua</TableHead>
                <TableHead>Sărbătoare</TableHead>
                <TableHead>Sursa</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {holidays.map((h) => (
                <TableRow key={h.date}>
                  <TableCell className="whitespace-nowrap font-medium">{formatRo(h.date)}</TableCell>
                  <TableCell className={[0, 6].includes(weekday(h.date)) ? "text-muted-foreground" : ""}>{weekdayRo(h.date)}</TableCell>
                  <TableCell>{h.name}</TableCell>
                  <TableCell>
                    {h.source === "legal" ? <Badge variant="secondary">Legală</Badge> : <Badge variant="warning">Decizie firmă</Badge>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Corecții pentru firmă</CardTitle>
          <CardDescription>
            Adăugați o zi liberă decisă de firmă sau scoateți o sărbătoare din calendar (de exemplu, dacă legea se schimbă înainte de
            actualizarea platformei). Fiecare corecție apare în jurnal.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {overrides.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Corecție</TableHead>
                  <TableHead>Motiv</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {overrides.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="whitespace-nowrap">{formatRo(o.date)}</TableCell>
                    <TableCell>{o.kind === "added" ? `Adăugată: ${o.name}` : "Scoasă din calendar"}</TableCell>
                    <TableCell>{o.reason ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      <ActionButton action={deleteHolidayOverrideAction.bind(null, o.id)} variant="ghost" confirm="Anulați această corecție?">
                        Anulează
                      </ActionButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Nicio corecție pentru {year}.</p>
          )}
          <OverrideForm year={year} legal={legal} />
        </CardContent>
      </Card>
    </div>
  );
}
