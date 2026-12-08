"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/app/settings", label: "Date firmă" },
  { href: "/app/settings/structure", label: "Structură" },
  { href: "/app/settings/schedules", label: "Programe de lucru" },
  { href: "/app/settings/holidays", label: "Sărbători legale" },
  { href: "/app/settings/leave", label: "Concedii" },
  { href: "/app/settings/variables", label: "Variabile" },
  { href: "/app/settings/visibility", label: "Vizibilitate manageri" },
  { href: "/app/settings/documents", label: "Documente" },
  { href: "/app/settings/templates", label: "Modele" },
  { href: "/app/settings/requests", label: "Solicitări" },
  { href: "/app/settings/alerts", label: "Alerte" },
  { href: "/app/settings/export", label: "Export complet" },
];

export function SettingsTabs() {
  const pathname = usePathname();
  return (
    <nav className="mb-6 flex gap-1 overflow-x-auto border-b" aria-label="Setări">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={pathname === t.href ? "page" : undefined}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground",
            pathname === t.href && "border-primary font-medium text-primary",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
