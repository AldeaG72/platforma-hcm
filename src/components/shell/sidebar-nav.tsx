"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Tooltip } from "@/components/ui/tooltip";
import type { NavItem, NavSection } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./nav-icon";

export function activeHref(sections: NavSection[], pathname: string) {
  // The longest matching link is the active one ("/app/settings" beats "/app").
  return sections
    .flatMap((s) => s.items.map((i) => i.href))
    .filter((h) => pathname === h || pathname.startsWith(`${h}/`))
    .sort((a, b) => b.length - a.length)[0];
}

export function SidebarNav({ sections, currentStage, collapsed = false, onNavigate }: {
  sections: NavSection[];
  currentStage: number;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const active = activeHref(sections, pathname);
  const showSectionTitles = sections.length > 1;

  const renderItem = (item: NavItem) => {
    const Icon = NAV_ICONS[item.icon];
    const isActive = active === item.href;
    if (item.stage > currentStage) {
      return (
        <li key={item.href}>
          <span className="flex items-center gap-3 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground/60" title={`Disponibil în etapa ${item.stage}`}>
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            {collapsed ? null : item.label}
          </span>
        </li>
      );
    }
    const link = (
      <Link
        href={item.href}
        onClick={onNavigate}
        aria-current={isActive ? "page" : undefined}
        aria-label={collapsed ? item.label : undefined}
        className={cn(
          "group relative flex items-center gap-3 rounded-md px-2.5 py-1.5 text-sm text-sidebar-foreground transition-colors duration-150 hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          collapsed && "justify-center px-0 py-2",
          isActive && "bg-card font-medium text-foreground shadow-xs ring-1 ring-border hover:bg-card",
        )}
      >
        <Icon className={cn("size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground", isActive && "text-primary group-hover:text-primary")} aria-hidden="true" />
        {collapsed ? null : <span className="truncate">{item.label}</span>}
      </Link>
    );
    return <li key={item.href}>{collapsed ? <Tooltip content={item.label}>{link}</Tooltip> : link}</li>;
  };

  return (
    <nav className="grid grid-cols-[minmax(0,1fr)] gap-5" aria-label="Meniu principal">
      {sections.map((section) => {
        const groups: { title?: string; items: NavItem[] }[] = [];
        for (const item of section.items) {
          const last = groups[groups.length - 1];
          if (last && last.title === item.group) last.items.push(item);
          else groups.push({ title: item.group, items: [item] });
        }
        return (
          <div key={section.key} className="grid grid-cols-[minmax(0,1fr)] gap-3">
            {showSectionTitles && !collapsed ? (
              <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{section.title}</div>
            ) : null}
            {groups.map((g, i) => (
              <div key={i}>
                {g.title && !collapsed ? <div className="mb-1 px-2.5 text-xs font-medium text-muted-foreground">{g.title}</div> : null}
                {g.title && collapsed ? <div className="mx-auto mb-2 h-px w-6 bg-border" aria-hidden="true" /> : null}
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">{g.items.map(renderItem)}</ul>
              </div>
            ))}
          </div>
        );
      })}
    </nav>
  );
}
