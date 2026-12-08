"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, RotateCcw, UserRoundSearch } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NativeSelect } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type EmployeeRow = {
  personId: string;
  name: string;
  employeeNo: string;
  jobTitle: string;
  departments: string[];
  managers: string[];
  startDate: string | null;
  startLabel: string;
  seniorityYears: number | null;
  probationEnd: string | null;
  probationLabel: string;
  status: "active" | "suspended" | "terminated" | "none";
  badges: { label: string; tone: "outline" | "warning" | "secondary" | "info" }[];
};

type ColKey = "employeeNo" | "jobTitle" | "department" | "manager" | "startDate" | "seniority" | "status" | "probation";
const COLUMNS: { key: ColKey; label: string; default: boolean }[] = [
  { key: "employeeNo", label: "Marcă", default: true },
  { key: "jobTitle", label: "Funcție", default: true },
  { key: "department", label: "Departament", default: true },
  { key: "manager", label: "Manager", default: true },
  { key: "status", label: "Stare", default: true },
  { key: "startDate", label: "Angajat din", default: true },
  { key: "seniority", label: "Vechime (ani)", default: false },
  { key: "probation", label: "Sfârșit probă", default: false },
];
const DEFAULT_COLS = COLUMNS.filter((c) => c.default).map((c) => c.key);
const STORAGE = "hcm.employees.columns";
const EMPTY = "__empty__";

const STATUS: Record<EmployeeRow["status"], { label: string; cls: string }> = {
  active: { label: "Activ", cls: "bg-success/12 text-success" },
  suspended: { label: "Suspendat", cls: "bg-warning/15 text-[color-mix(in_oklab,var(--warning)_55%,var(--foreground))]" },
  terminated: { label: "Încetat", cls: "bg-muted text-muted-foreground" },
  none: { label: "Fără contract", cls: "bg-muted text-muted-foreground" },
};

// Column choice is remembered per browser (no personal data).
const listeners = new Set<() => void>();
function readCols(): string {
  try {
    return localStorage.getItem(STORAGE) ?? "";
  } catch {
    return "";
  }
}
function writeCols(cols: ColKey[] | null) {
  try {
    if (cols) localStorage.setItem(STORAGE, cols.join(","));
    else localStorage.removeItem(STORAGE);
  } catch {}
  listeners.forEach((l) => l());
}

export function EmployeesTable({ rows, total, emptyText }: { rows: EmployeeRow[]; total: number; emptyText: string }) {
  const stored = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readCols,
    () => "",
  );
  const cols = useMemo(() => {
    const keys = stored.split(",").filter((k): k is ColKey => COLUMNS.some((c) => c.key === k));
    return keys.length ? keys : DEFAULT_COLS;
  }, [stored]);
  const show = (k: ColKey) => cols.includes(k);

  const [sort, setSort] = useState<{ key: "name" | ColKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [dept, setDept] = useState("");
  const [mgr, setMgr] = useState("");

  const departments = useMemo(() => [...new Set(rows.flatMap((r) => r.departments))].sort((a, b) => a.localeCompare(b, "ro")), [rows]);
  const managers = useMemo(() => [...new Set(rows.flatMap((r) => r.managers))].sort((a, b) => a.localeCompare(b, "ro")), [rows]);

  const shown = useMemo(() => {
    const match = (vals: string[], f: string) => !f || (f === EMPTY ? vals.length === 0 : vals.includes(f));
    const val = (r: EmployeeRow): string | number => {
      switch (sort.key) {
        case "employeeNo":
          return r.employeeNo.padStart(12, "0");
        case "jobTitle":
          return r.jobTitle;
        case "department":
          return r.departments.join(", ");
        case "manager":
          return r.managers.join(", ");
        case "startDate":
        case "seniority":
          return r.startDate ?? "";
        case "probation":
          return r.probationEnd ?? "";
        case "status":
          return r.status;
        default:
          return r.name;
      }
    };
    return rows
      .filter((r) => match(r.departments, dept) && match(r.managers, mgr))
      .sort((a, b) => {
        const x = val(a);
        const y = val(b);
        const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ro");
        return c * sort.dir || a.name.localeCompare(b.name, "ro");
      });
  }, [rows, dept, mgr, sort]);

  const head = (k: "name" | ColKey, children: React.ReactNode, className?: string) => {
    const active = sort.key === k;
    const Icon = active ? (sort.dir === 1 ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <TableHead key={k} className={className} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button
          type="button"
          onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? ((-s.dir) as 1 | -1) : 1 }))}
          className={cn("-ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", active && "text-foreground")}
        >
          {children}
          <Icon className={cn("size-3", !active && "opacity-40")} aria-hidden="true" />
        </button>
      </TableHead>
    );
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <label htmlFor="f-dept" className="text-xs font-medium text-muted-foreground">
            Departament
          </label>
          <NativeSelect id="f-dept" value={dept} onChange={(e) => setDept(e.target.value)} className="h-8 w-48 text-sm">
            <option value="">Toate</option>
            <option value={EMPTY}>(necompletat)</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1">
          <label htmlFor="f-mgr" className="text-xs font-medium text-muted-foreground">
            Manager
          </label>
          <NativeSelect id="f-mgr" value={mgr} onChange={(e) => setMgr(e.target.value)} className="h-8 w-48 text-sm">
            <option value="">Toți</option>
            <option value={EMPTY}>(fără manager)</option>
            {managers.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
            {shown.length} din {total} {total === 1 ? "angajat" : "angajați"}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex h-8 items-center gap-2 rounded-md border bg-card px-3 text-xs font-medium shadow-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Columns3 className="size-4" aria-hidden="true" /> Coloane ({cols.length})
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Coloane afișate</DropdownMenuLabel>
              {COLUMNS.map((c) => (
                <DropdownMenuItem
                  key={c.key}
                  onSelect={(e) => {
                    e.preventDefault();
                    const next = show(c.key) ? cols.filter((k) => k !== c.key) : COLUMNS.map((x) => x.key).filter((k) => k === c.key || cols.includes(k));
                    writeCols(next.length ? next : DEFAULT_COLS);
                  }}
                  role="menuitemcheckbox"
                  aria-checked={show(c.key)}
                >
                  <span className={cn("flex size-4 items-center justify-center rounded border", show(c.key) && "border-primary bg-primary text-primary-foreground")} aria-hidden="true">
                    {show(c.key) ? "✓" : ""}
                  </span>
                  {c.label}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => writeCols(null)}>
                <RotateCcw aria-hidden="true" /> Înapoi la coloanele implicite
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {shown.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <UserRoundSearch className="size-5" aria-hidden="true" />
          </span>
          <p className="max-w-sm text-sm text-muted-foreground">{rows.length ? "Niciun angajat nu corespunde filtrelor alese. Schimbați departamentul sau managerul." : emptyText}</p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                {head("name", "Nume")}
                {show("employeeNo") ? head("employeeNo", "Marcă") : null}
                {show("jobTitle") ? head("jobTitle", "Funcție") : null}
                {show("department") ? head("department", "Departament", "hidden md:table-cell") : null}
                {show("manager") ? head("manager", "Manager", "hidden lg:table-cell") : null}
                {show("status") ? head("status", "Stare") : null}
                {show("startDate") ? head("startDate", "Angajat din", "hidden sm:table-cell") : null}
                {show("seniority") ? head("seniority", "Vechime", "hidden sm:table-cell") : null}
                {show("probation") ? head("probation", "Sfârșit probă", "hidden sm:table-cell") : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => (
                <TableRow key={r.personId}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <Avatar name={r.name} />
                      <div className="min-w-0">
                        <Link href={`/app/employees/${r.personId}`} className="font-medium underline-offset-4 hover:underline">
                          {r.name}
                        </Link>
                        {r.badges.length ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {r.badges.map((b) => (
                              <Badge key={b.label} variant={b.tone}>
                                {b.label}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>
                  {show("employeeNo") ? <TableCell className="text-muted-foreground">{r.employeeNo || "—"}</TableCell> : null}
                  {show("jobTitle") ? <TableCell>{r.jobTitle || "—"}</TableCell> : null}
                  {show("department") ? <TableCell className="hidden md:table-cell">{r.departments.join(", ") || <Missing />}</TableCell> : null}
                  {show("manager") ? <TableCell className="hidden lg:table-cell">{r.managers.join(", ") || <Missing />}</TableCell> : null}
                  {show("status") ? (
                    <TableCell>
                      <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", STATUS[r.status].cls)}>
                        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                        {STATUS[r.status].label}
                      </span>
                    </TableCell>
                  ) : null}
                  {show("startDate") ? <TableCell className="hidden text-muted-foreground sm:table-cell">{r.startLabel}</TableCell> : null}
                  {show("seniority") ? <TableCell className="hidden sm:table-cell">{r.seniorityYears ?? "—"}</TableCell> : null}
                  {show("probation") ? <TableCell className="hidden text-muted-foreground sm:table-cell">{r.probationLabel}</TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function Missing() {
  return <span className="text-muted-foreground/70">necompletat</span>;
}
