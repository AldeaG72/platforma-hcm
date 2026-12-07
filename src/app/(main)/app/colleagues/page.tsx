import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo } from "@/lib/dates";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { colleagues } from "@/server/leave";
import { todayIso } from "@/server/personnel";

export const metadata = { title: "Colegi" };

/** Company directory: names, roles and work contacts only (no personal data). */
export default async function ColleaguesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["employee"]);
  const q = ((await searchParams).q ?? "").trim().toLocaleLowerCase("ro");
  const all = await colleagues(await leaveActorOf(viewer), todayIso());
  const rows = q ? all.filter((r) => `${r.lastName} ${r.firstName} ${r.jobTitle} ${r.departmentName ?? ""}`.toLocaleLowerCase("ro").includes(q)) : all;
  return (
    <div className="max-w-5xl">
      <PageHeader title="Colegi" description="Datele de contact de serviciu ale colegilor." />
      <form className="mb-4" action="/app/colleagues">
        <Input name="q" defaultValue={q} placeholder="Caută după nume, funcție sau departament" className="max-w-sm" aria-label="Caută colegi" />
      </form>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nume</TableHead>
              <TableHead>Funcția</TableHead>
              <TableHead className="hidden md:table-cell">Departament</TableHead>
              <TableHead className="hidden sm:table-cell">Contact</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <div className="font-medium">
                    {r.lastName} {r.firstName}
                  </div>
                  {r.awayUntil ? <Badge variant="secondary">Absent până la {formatRo(r.awayUntil)}</Badge> : null}
                </TableCell>
                <TableCell>{r.jobTitle}</TableCell>
                <TableCell className="hidden md:table-cell">{r.departmentName ?? "—"}</TableCell>
                <TableCell className="hidden text-xs sm:table-cell">
                  {r.workEmail ? <a href={`mailto:${r.workEmail}`} className="hover:underline">{r.workEmail}</a> : null}
                  {r.workPhone ? <div>{r.workPhone}</div> : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
