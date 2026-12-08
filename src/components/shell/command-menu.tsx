"use client";

import { Command } from "cmdk";
import { CornerDownLeft, Moon, Search, Sun, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { NavSection } from "@/lib/navigation";
import { NAV_ICONS } from "./nav-icon";

const itemClass =
  "flex cursor-pointer select-none items-center gap-3 rounded-md px-2.5 py-2 text-sm text-foreground/90 data-[selected=true]:bg-muted data-[selected=true]:text-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

/** Global search (Ctrl/⌘+K): jump to any page of the menu, search employees, switch theme. */
export function CommandMenu({ sections, canSearchEmployees }: { sections: NavSection[]; canSearchEmployees: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("open-command-menu", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("open-command-menu", onOpen);
    };
  }, []);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent hideClose className="max-w-xl gap-0 overflow-hidden p-0" aria-describedby={undefined}>
        <DialogTitle className="sr-only">Căutare</DialogTitle>
        <Command loop className="flex flex-col" label="Căutare globală">
          <div className="flex items-center gap-2 border-b px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Caută o pagină, un angajat sau o acțiune…"
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:block">Esc</kbd>
          </div>
          <Command.List className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
            <Command.Empty className="px-3 py-8 text-center text-sm text-muted-foreground">Niciun rezultat pentru „{query}”.</Command.Empty>
            {canSearchEmployees && query.trim().length >= 2 ? (
              <Command.Group heading="Angajați" className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground">
                <Command.Item value={`__employees ${query}`} onSelect={() => go(`/app/employees?q=${encodeURIComponent(query.trim())}`)} className={itemClass}>
                  <Users aria-hidden="true" /> Caută „{query.trim()}” printre angajați
                  <CornerDownLeft className="ml-auto" aria-hidden="true" />
                </Command.Item>
              </Command.Group>
            ) : null}
            {sections.map((s) => (
              <Command.Group
                key={s.key}
                heading={s.title}
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {s.items.map((i) => {
                  const Icon = NAV_ICONS[i.icon];
                  return (
                    <Command.Item key={i.href} value={`${s.title} ${i.group ?? ""} ${i.label}`} onSelect={() => go(i.href)} className={itemClass}>
                      <Icon aria-hidden="true" /> {i.label}
                      {i.group ? <span className="ml-auto text-xs text-muted-foreground">{i.group}</span> : null}
                    </Command.Item>
                  );
                })}
              </Command.Group>
            ))}
            <Command.Group heading="Acțiuni" className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground">
              {canSearchEmployees ? (
                <Command.Item value="angajat nou adaugă" onSelect={() => go("/app/employees/new")} className={itemClass}>
                  <UserPlus aria-hidden="true" /> Angajat nou
                </Command.Item>
              ) : null}
              <Command.Item
                value="temă întunecată luminoasă dark light"
                onSelect={() => {
                  setTheme(resolvedTheme === "dark" ? "light" : "dark");
                  setOpen(false);
                }}
                className={itemClass}
              >
                {resolvedTheme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
                {resolvedTheme === "dark" ? "Temă luminoasă" : "Temă întunecată"}
              </Command.Item>
            </Command.Group>
          </Command.List>
          <div className="flex items-center gap-4 border-t bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
            <span><kbd className="font-sans">↑↓</kbd> navighează</span>
            <span><kbd className="font-sans">↵</kbd> deschide</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

export function SearchTrigger() {
  const mac = useSyncExternalStore(
    () => () => {},
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("open-command-menu"))}
      className="flex h-9 w-full max-w-sm items-center gap-2 rounded-md border bg-card px-3 text-sm text-muted-foreground shadow-xs transition-colors hover:border-foreground/20 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="Căutare (Ctrl+K)"
    >
      <Search className="size-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 truncate text-left">Caută…</span>
      <kbd className="ml-auto hidden rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium sm:inline">{mac ? "⌘" : "Ctrl"} K</kbd>
    </button>
  );
}
