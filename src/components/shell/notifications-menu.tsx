"use client";

import { Bell, ChevronRight } from "lucide-react";
import Link from "next/link";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Alert } from "@/lib/alerts";
import { cn } from "@/lib/utils";

export function NotificationsMenu({ alerts, total, urgent, allHref }: { alerts: Alert[]; total: number; urgent: number; allHref: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={total ? `Alerte: ${total}` : "Alerte"}
        className="relative flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Bell className="size-4" aria-hidden="true" />
        {total ? (
          <span
            className={cn(
              "absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-4 tabular-nums",
              urgent ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground",
            )}
          >
            {total > 99 ? "99+" : total}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[22rem] p-0">
        <div className="flex items-center justify-between px-3 py-2.5">
          <span className="text-sm font-semibold">Alerte</span>
          <span className="text-xs text-muted-foreground">{total ? `${total} active` : "Nicio alertă"}</span>
        </div>
        <DropdownMenuSeparator className="mx-0 my-0" />
        {alerts.length ? (
          <div className="max-h-80 overflow-y-auto p-1">
            {alerts.map((a, i) => (
              <DropdownMenuItem key={i} asChild className="items-start">
                <Link href={a.href}>
                  <span
                    aria-hidden="true"
                    className={cn("mt-1.5 size-2 shrink-0 rounded-full", a.severity === "danger" ? "bg-destructive" : a.severity === "warning" ? "bg-warning" : "bg-info")}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{a.name}</span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">{a.text}</span>
                  </span>
                </Link>
              </DropdownMenuItem>
            ))}
          </div>
        ) : (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">Totul e în ordine. Nu există alerte acum.</p>
        )}
        <DropdownMenuSeparator className="mx-0 my-0" />
        <div className="p-1">
          <DropdownMenuItem asChild>
            <Link href={allHref} className="justify-between font-medium">
              Vezi toate alertele <ChevronRight aria-hidden="true" />
            </Link>
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
