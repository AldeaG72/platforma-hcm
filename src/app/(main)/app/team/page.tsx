import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatRo } from "@/lib/dates";
import { SENSITIVE_FIELDS } from "@/lib/leave";
import { CONTRACT_STATUS_LABELS, formatMoney } from "@/lib/personnel-labels";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { teamMembers } from "@/server/leave";
import { todayIso } from "@/server/personnel";

export const metadata = { title: "Echipa mea" };

/** The people below the manager, with only the fields managers may see (SPEC §2.3). */
export default async function TeamPage() {
  const viewer = await requireCompanyRole(["manager"]);
  const today = todayIso();
  const { members, allowed } = await teamMembers(await leaveActorOf(viewer), today);
  const extra = SENSITIVE_FIELDS.filter((f) => allowed.has(f.key) && ["cnp", "birthDate", "salary"].includes(f.key));
  return (
    <>
      <PageHeader title="Echipa mea" description={`${members.length} ${members.length === 1 ? "persoană" : "persoane"} în subordine (direct și indirect).`} />
      {members.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Nu aveți persoane în subordine.</CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nume</TableHead>
                <TableHead>Funcția</TableHead>
                <TableHead className="hidden md:table-cell">Departament</TableHead>
                <TableHead className="hidden lg:table-cell">Contact</TableHead>
                {extra.map((f) => (
                  <TableHead key={f.key} className="hidden lg:table-cell">
                    {f.label}
                  </TableHead>
                ))}
                <TableHead>Azi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.contractId}>
                  <TableCell>
                    <div className="font-medium">{m.name}</div>
                    <div className="text-xs text-muted-foreground">
                      Marca {m.employeeNo}
                      {!m.direct && m.managerName ? ` · prin ${m.managerName}` : ""}
                    </div>
                  </TableCell>
                  <TableCell>{m.jobTitle}</TableCell>
                  <TableCell className="hidden md:table-cell">{m.departmentName ?? "—"}</TableCell>
                  <TableCell className="hidden text-xs lg:table-cell">
                    {m.workEmail ?? ""}
                    {m.workPhone ? <div>{m.workPhone}</div> : null}
                  </TableCell>
                  {extra.map((f) => (
                    <TableCell key={f.key} className="hidden lg:table-cell">
                      {f.key === "cnp" ? m.sensitive.cnp : f.key === "birthDate" ? (m.sensitive.birthDate ? formatRo(m.sensitive.birthDate) : "—") : formatMoney(m.sensitive.salary ?? null)}
                    </TableCell>
                  ))}
                  <TableCell>
                    {m.awayUntil ? (
                      <Badge variant="warning">
                        {m.awayUntil.label} până la {formatRo(m.awayUntil.endDate)}
                      </Badge>
                    ) : m.status === "suspended" ? (
                      <Badge variant="secondary">{CONTRACT_STATUS_LABELS.suspended}</Badge>
                    ) : (
                      <Badge variant="success">Prezent</Badge>
                    )}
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
