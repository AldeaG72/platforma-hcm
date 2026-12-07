"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronRight, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatRo } from "@/lib/dates";
import { buildTree, type TreeNode } from "@/lib/hierarchy";

export type OrgItem = {
  personId: string;
  managerPersonId: string | null;
  name: string;
  jobTitle: string;
  otherJobs: string[];
  department: string | null;
  team: string | null;
  workPoint: string | null;
  costCenter: string | null;
  workEmail: string | null;
  workPhone: string | null;
  startDate: string;
};

type Group = "department" | "workPoint" | "costCenter";

function PersonCard({ p, canOpen, count }: { p: OrgItem; canOpen: boolean; count?: number }) {
  return (
    <details className="group inline-block min-w-56 max-w-80 rounded-md border bg-card px-3 py-2 align-top text-sm shadow-xs open:ring-1 open:ring-primary/30">
      <summary className="cursor-pointer list-none">
        <span className="font-medium">{p.name}</span>
        {count ? <span className="ml-2 rounded-full bg-muted px-1.5 text-xs text-muted-foreground" title="Oameni în subordine">{count}</span> : null}
        <span className="block text-xs text-muted-foreground">{p.jobTitle}</span>
      </summary>
      <dl className="mt-2 grid gap-1 border-t pt-2 text-xs">
        {p.otherJobs.length ? <div>Și: {p.otherJobs.join(", ")}</div> : null}
        <div>
          {p.department ?? "Fără departament"}
          {p.team ? ` · ${p.team}` : ""}
        </div>
        {p.workPoint ? <div>{p.workPoint}</div> : null}
        {p.workEmail ? <div>{p.workEmail}</div> : null}
        {p.workPhone ? <div>{p.workPhone}</div> : null}
        <div className="text-muted-foreground">În firmă din {formatRo(p.startDate)}</div>
        {canOpen ? (
          <Link href={`/app/employees/${p.personId}`} className="underline">
            Deschide fișa
          </Link>
        ) : null}
      </dl>
    </details>
  );
}

function Branch({ node, canOpen, depth, expandAll }: { node: TreeNode<OrgItem>; canOpen: boolean; depth: number; expandAll: boolean }) {
  const [open, setOpen] = useState(depth < 2);
  const isOpen = expandAll || open;
  return (
    <li className="relative">
      <div className="flex items-start gap-1">
        {node.children.length ? (
          <button type="button" onClick={() => setOpen(!isOpen)} aria-expanded={isOpen} aria-label={isOpen ? "Restrânge" : "Extinde"} className="mt-2 rounded p-0.5 hover:bg-muted">
            <ChevronRight className={`size-4 transition-transform ${isOpen ? "rotate-90" : ""}`} />
          </button>
        ) : (
          <span className="inline-block w-5" />
        )}
        <PersonCard p={node} canOpen={canOpen} count={node.total || undefined} />
      </div>
      {node.children.length && isOpen ? (
        <ul className="ml-3 mt-2 grid gap-2 border-l pl-5">
          {node.children.map((c) => (
            <Branch key={c.personId} node={c} canOpen={canOpen} depth={depth + 1} expandAll={expandAll} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function OrgChart({ people, canOpen }: { people: OrgItem[]; canOpen: boolean }) {
  const [view, setView] = useState<"hierarchy" | Group>("hierarchy");
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const matches = (p: OrgItem) =>
    !query || [p.name, p.jobTitle, p.department, p.team].some((x) => x?.toLowerCase().includes(query));
  const tree = useMemo(() => buildTree(people, (a, b) => a.name.localeCompare(b.name, "ro")), [people]);

  const groups = useMemo(() => {
    if (view === "hierarchy") return [];
    const key = (p: OrgItem) => (view === "department" ? p.department : view === "workPoint" ? p.workPoint : p.costCenter) ?? "Nealocat";
    const map = new Map<string, OrgItem[]>();
    for (const p of people.filter(matches)) map.set(key(p), [...(map.get(key(p)) ?? []), p]);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b, "ro"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, view, query]);

  const views: [typeof view, string][] = [
    ["hierarchy", "Ierarhică"],
    ["department", "Departamente și echipe"],
    ["workPoint", "Puncte de lucru"],
    ["costCenter", "Centre de cost"],
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Vedere">
          {views.map(([v, label]) => (
            <Button key={v} size="sm" variant={view === v ? "default" : "outline"} onClick={() => setView(v)} aria-pressed={view === v}>
              {label}
            </Button>
          ))}
        </div>
        <div className="grid gap-1">
          <Label htmlFor="org-q" className="text-xs">
            Caută
          </Label>
          <Input id="org-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nume, funcție, departament" className="h-9 w-64" />
        </div>
        <Button size="sm" variant="outline" onClick={() => window.print()}>
          <Printer className="size-4" /> Tipărește / PDF
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{people.length} oameni activi. Apăsați pe un nume pentru fișa scurtă.</p>

      {view === "hierarchy" ? (
        query ? (
          <ul className="grid gap-2">
            {people.filter(matches).map((p) => (
              <li key={p.personId}>
                <PersonCard p={p} canOpen={canOpen} />
                <span className="ml-2 text-xs text-muted-foreground">
                  Manager: {people.find((m) => m.personId === p.managerPersonId)?.name ?? "—"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="grid gap-3 overflow-x-auto pb-4">
            {tree.map((n) => (
              <Branch key={n.personId} node={n} canOpen={canOpen} depth={0} expandAll={false} />
            ))}
          </ul>
        )
      ) : (
        <div className="grid gap-6">
          {groups.map(([name, members]) => {
            const teams = new Map<string, OrgItem[]>();
            for (const m of members) {
              const t = view === "department" ? (m.team ?? "") : "";
              teams.set(t, [...(teams.get(t) ?? []), m]);
            }
            return (
              <section key={name}>
                <h2 className="mb-2 font-semibold">
                  {name} <span className="text-sm font-normal text-muted-foreground">({members.length})</span>
                </h2>
                {[...teams.entries()]
                  .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b, "ro")))
                  .map(([teamName, list]) => (
                    <div key={teamName} className="mb-3">
                      {teamName ? <h3 className="mb-1 text-sm text-muted-foreground">Echipa {teamName}</h3> : null}
                      <div className="flex flex-wrap gap-2">
                        {list.map((p) => (
                          <PersonCard key={p.personId} p={p} canOpen={canOpen} />
                        ))}
                      </div>
                    </div>
                  ))}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
