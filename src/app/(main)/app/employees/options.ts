import "server-only";
import type { Lookups } from "@/server/personnel";
import { FIXED_TERM_REASONS } from "@/server/personnel-input";
import type { ContractOptions } from "./contract-fields";

/** Lists for the contract form; inactive items stay selectable only if already in use. */
export function contractOptions(l: Lookups, opts: { excludePersonId?: string; keep?: (string | null | undefined)[] } = {}): ContractOptions {
  const keep = new Set(opts.keep?.filter(Boolean) as string[]);
  const usable = <T extends { id: string; isActive: boolean }>(list: T[]) => list.filter((x) => x.isActive || keep.has(x.id));
  return {
    departments: usable(l.departments).map((d) => ({ value: d.id, label: d.name })),
    teams: usable(l.teams).map((t) => ({ value: t.id, label: t.name, departmentId: t.departmentId })),
    workPoints: usable(l.workPoints).map((w) => ({ value: w.id, label: w.name })),
    costCenters: usable(l.costCenters).map((c) => ({ value: c.id, label: `${c.code} – ${c.name}` })),
    schedules: usable(l.schedules).map((s) => ({ value: s.id, label: s.name })),
    managers: l.managers.filter((m) => m.id !== opts.excludePersonId).map((m) => ({ value: m.id, label: m.name })),
    fixedTermReasons: FIXED_TERM_REASONS,
  };
}
