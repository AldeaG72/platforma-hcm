"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { NavSection } from "@/lib/navigation";
import { SidebarNav } from "./sidebar-nav";

export function AppShell({ sections, currentStage, header, children }: {
  sections: NavSection[];
  currentStage: number;
  header: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen md:grid md:grid-cols-[16rem_1fr]">
      {/* Desktop sidebar */}
      <aside className="hidden border-r bg-card md:block">
        <div className="sticky top-0 max-h-screen overflow-y-auto p-4">
          <Link href="/" className="mb-6 block px-3 text-lg font-semibold text-primary">
            Platforma HCM
          </Link>
          <SidebarNav sections={sections} currentStage={currentStage} />
        </div>
      </aside>

      {/* Mobile drawer */}
      {open ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-card p-4 shadow-lg">
            <div className="mb-4 flex items-center justify-between">
              <span className="px-3 text-lg font-semibold text-primary">Platforma HCM</span>
              <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Închide meniul">
                <X />
              </Button>
            </div>
            <SidebarNav sections={sections} currentStage={currentStage} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card/95 px-3 backdrop-blur md:px-6">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setOpen(true)} aria-label="Deschide meniul">
            <Menu />
          </Button>
          {header}
        </header>
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
