"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavSection } from "@/lib/navigation";
import { cn } from "@/lib/utils";

export function SidebarNav({ sections, currentStage, onNavigate }: {
  sections: NavSection[];
  currentStage: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const allHrefs = sections.flatMap((s) => s.items.map((i) => i.href));
  // The longest matching link is the active one ("/app/settings" beats "/app").
  const active = allHrefs
    .filter((h) => pathname === h || pathname.startsWith(`${h}/`))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <nav className="grid gap-5" aria-label="Meniu principal">
      {sections.map((section) => (
        <div key={section.key}>
          <div className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{section.title}</div>
          <ul className="grid gap-0.5">
            {section.items.map((item) => {
              const available = item.stage <= currentStage;
              if (!available) {
                return (
                  <li key={item.href}>
                    <span
                      className="flex items-center justify-between rounded-md px-3 py-1.5 text-sm text-muted-foreground/70"
                      title={`Disponibil în etapa ${item.stage}`}
                    >
                      {item.label}
                      <span className="text-[10px]">etapa {item.stage}</span>
                    </span>
                  </li>
                );
              }
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active === item.href ? "page" : undefined}
                    className={cn(
                      "block rounded-md px-3 py-1.5 text-sm hover:bg-accent",
                      active === item.href && "bg-accent font-medium text-primary",
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
