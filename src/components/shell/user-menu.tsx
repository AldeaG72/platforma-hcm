"use client";

import { LogOut, Monitor, Moon, ShieldCheck, Sun } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { signOutAction } from "@/app/(auth)/actions";
import { Avatar } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export function UserMenu({ name, email, roleLabels }: { name: string; email: string; roleLabels: string[] }) {
  const { theme, setTheme } = useTheme();
  const themes = [
    { key: "light", label: "Luminos", icon: Sun },
    { key: "dark", label: "Întunecat", icon: Moon },
    { key: "system", label: "Ca sistemul", icon: Monitor },
  ] as const;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Meniul contului"
        className="flex items-center gap-2 rounded-full p-0.5 transition-shadow hover:ring-2 hover:ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Avatar name={name} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="flex items-center gap-3 px-2 py-2">
          <Avatar name={name} className="size-9" />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{name}</div>
            <div className="truncate text-xs text-muted-foreground">{email}</div>
          </div>
        </div>
        {roleLabels.length ? <div className="px-2 pb-2 text-xs text-muted-foreground">{roleLabels.join(" · ")}</div> : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account/security">
            <ShieldCheck aria-hidden="true" /> Securitatea contului
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Temă</DropdownMenuLabel>
        <div className="grid grid-cols-3 gap-1 px-1 pb-1" role="group" aria-label="Temă">
          {themes.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTheme(t.key)}
              aria-pressed={theme === t.key}
              className={cn(
                "flex flex-col items-center gap-1 rounded-md border border-transparent py-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                theme === t.key && "border-border bg-muted text-foreground",
              )}
            >
              <t.icon className="size-4" aria-hidden="true" />
              {t.label}
            </button>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            void signOutAction();
          }}
        >
          <LogOut aria-hidden="true" /> Ieșire
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
