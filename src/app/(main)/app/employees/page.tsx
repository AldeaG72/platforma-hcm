import Link from "next/link";
import { Download, Plus, Upload } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatRo } from "@/lib/dates";
import { CONTRACT_STATUS_LABELS } from "@/lib/personnel-labels";
import { requireCompanyRole } from "@/lib/viewer";
import { getLookups, listEmployees, todayIso } from "@/server/personnel";

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const viewer = await requireCompanyRole(["hr"]);
  const sp = await searchParams;
  const status =
    sp.status === "terminated" || sp.status === "all" ? sp.status : "active";
  const [employees, lookups] = await Promise.all([
    listEmployees(viewer.companyId, {
      q: sp.q,
      departmentId: sp.dept || undefined,
      status,
    }),
    getLookups(viewer.companyId),
  ]);
  const today = todayIso();

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Angajați"
        description={`${employees.length} ${employees.length === 1 ? "persoană" : "persoane"}`}
        actions={
          <>
            <Link
              href="/app/employees/export"
              className={buttonVariants({ variant: "outline" })}
              prefetch={false}
            >
              <Download className="size-4" />{" "}
              <span className="hidden sm:inline">Export Excel</span>
            </Link>
            <Link
              href="/app/employees/import"
              className={buttonVariants({ variant: "outline" })}
            >
              <Upload className="size-4" />{" "}
              <span className="hidden sm:inline">Import Excel</span>
            </Link>
            <Link href="/app/employees/new" className={buttonVariants()}>
              <Plus className="size-4" /> Angajat nou
            </Link>
          </>
        }
      />
      <form
        className="mb-4 grid gap-3 sm:grid-cols-[1fr_200px_160px_auto] sm:items-end"
        role="search"
      >
        <div className="grid gap-1.5">
          <Label htmlFor="q">Caută</Label>
          <Input
            id="q"
            name="q"
            defaultValue={sp.q}
            placeholder="Nume, CNP sau marcă"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="dept">Departament</Label>
          <NativeSelect id="dept" name="dept" defaultValue={sp.dept ?? ""}>
            <option value="">Toate</option>
            {lookups.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="status">Stare</Label>
          <NativeSelect id="status" name="status" defaultValue={status}>
            <option value="active">Activi</option>
            <option value="terminated">Plecați</option>
            <option value="all">Toți</option>
          </NativeSelect>
        </div>
        <button
          type="submit"
          className={buttonVariants({ variant: "secondary" })}
        >
          Filtrează
        </button>
      </form>

      {employees.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {sp.q || sp.dept
              ? "Niciun angajat nu corespunde filtrului."
              : "Nu există încă angajați. Adăugați primul angajat sau importați un fișier Excel."}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nume</TableHead>
                <TableHead>Marcă</TableHead>
                <TableHead>Funcție</TableHead>
                <TableHead className="hidden md:table-cell">
                  Departament
                </TableHead>
                <TableHead className="hidden lg:table-cell">Manager</TableHead>
                <TableHead className="hidden sm:table-cell">
                  Angajat din
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.map(({ contracts: all, ...e }) => {
                const contracts =
                  status === "active"
                    ? all.filter((c) => c.status !== "terminated")
                    : all;
                const rehired =
                  all.some((c) => c.status === "terminated") &&
                  all.some((c) => c.status !== "terminated");
                return (
                  <TableRow key={e.personId}>
                    <TableCell>
                      <Link
                        href={`/app/employees/${e.personId}`}
                        className="font-medium hover:underline"
                      >
                        {e.name}
                      </Link>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {e.foreign ? (
                          <Badge variant="outline">Străin</Badge>
                        ) : null}
                        {rehired ? (
                          <Badge variant="outline">Reangajat</Badge>
                        ) : null}
                        {contracts.length > 1 ? (
                          <Badge variant="outline">
                            {contracts.length} contracte
                          </Badge>
                        ) : null}
                        {contracts.some((c) => c.status === "suspended") ? (
                          <Badge variant="warning">
                            {CONTRACT_STATUS_LABELS.suspended}
                          </Badge>
                        ) : null}
                        {contracts.length &&
                        contracts.every((c) => c.status === "terminated") ? (
                          <Badge variant="secondary">
                            {CONTRACT_STATUS_LABELS.terminated}
                          </Badge>
                        ) : null}
                        {contracts.some(
                          (c) =>
                            c.status !== "terminated" &&
                            c.probationEndDate &&
                            c.probationEndDate >= today,
                        ) ? (
                          <Badge variant="outline">În probă</Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      {contracts.map((c) => c.employeeNo).join(", ")}
                    </TableCell>
                    <TableCell>
                      {contracts.map((c) => c.jobTitle).join(" / ")}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {[
                        ...new Set(
                          contracts
                            .map((c) => c.departmentName)
                            .filter(Boolean),
                        ),
                      ].join(", ") || "—"}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      {[
                        ...new Set(
                          contracts.map((c) => c.managerName).filter(Boolean),
                        ),
                      ].join(", ") || "—"}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {contracts[0] ? formatRo(contracts[0].startDate!) : "—"}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
