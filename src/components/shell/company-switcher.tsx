"use client";

import { Building2, Check, ChevronsUpDown } from "lucide-react";
import { useTransition } from "react";
import { switchCompanyAction } from "@/app/(main)/shell-actions";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Membership } from "@/lib/access";
import { cn } from "@/lib/utils";

export function CompanySwitcher({ memberships, activeId, collapsed = false }: { memberships: Membership[]; activeId: string | null; collapsed?: boolean }) {
  const [pending, start] = useTransition();
  if (memberships.length === 0) return null;
  const active = memberships.find((m) => m.companyId === activeId) ?? memberships[0];
  const face = (
    <>
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-card text-muted-foreground shadow-xs">
        <Building2 className="size-3.5" aria-hidden="true" />
      </span>
      {collapsed ? null : (
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-medium">{active.companyName}</span>
          <span className="block text-xs text-muted-foreground">Firma activă</span>
        </span>
      )}
    </>
  );
  if (memberships.length === 1) {
    return <div className={cn("flex items-center gap-2.5 px-1.5 py-1", collapsed && "justify-center px-0")} title={active.companyName}>{face}</div>;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Firma activă"
        disabled={pending}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-md px-1.5 py-1 transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
          collapsed && "justify-center px-0",
        )}
      >
        {face}
        {collapsed ? null : <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Schimbă firma</DropdownMenuLabel>
        {memberships.map((m) => (
          <DropdownMenuItem
            key={m.companyId}
            onSelect={() => {
              const fd = new FormData();
              fd.set("companyId", m.companyId);
              start(() => switchCompanyAction(fd));
            }}
          >
            <Building2 aria-hidden="true" />
            <span className="flex-1 truncate">{m.companyName}</span>
            {m.companyId === active.companyId ? <Check className="!text-primary" aria-hidden="true" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
