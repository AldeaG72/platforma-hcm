"use client";

import { Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { NavSection } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { Membership } from "@/lib/access";
import { CompanySwitcher } from "./company-switcher";
import { SidebarNav } from "./sidebar-nav";

export const SIDEBAR_COOKIE = "sidebar_collapsed";

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-[13px] font-bold text-primary-foreground shadow-xs">H</span>
      {compact ? null : <span className="text-[15px] font-semibold tracking-tight">Platforma HCM</span>}
    </Link>
  );
}

export function AppShell({ sections, currentStage, memberships, activeCompanyId, headerRight, search, defaultCollapsed, children }: {
  sections: NavSection[];
  currentStage: number;
  memberships: Membership[];
  activeCompanyId: string | null;
  headerRight: React.ReactNode;
  search: React.ReactNode;
  defaultCollapsed: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const pathname = usePathname();

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <TooltipProvider delayDuration={300}>
      <div className={cn("min-h-screen md:grid md:transition-[grid-template-columns] md:duration-200", collapsed ? "md:grid-cols-[4rem_1fr]" : "md:grid-cols-[15.5rem_1fr]")}>
        <a href="#main" className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:shadow-md">
          Sari la conținut
        </a>
        {/* Desktop sidebar */}
        <aside className="hidden border-r bg-sidebar md:block">
          <div className="sticky top-0 flex h-screen flex-col">
            <div className={cn("flex h-14 items-center px-4", collapsed && "justify-center px-0")}>
              <Logo compact={collapsed} />
            </div>
            <div className={cn("px-3 pb-3", collapsed && "px-2")}><CompanySwitcher memberships={memberships} activeId={activeCompanyId} collapsed={collapsed} /></div>
            <div className={cn("flex-1 overflow-y-auto px-3 pb-4", collapsed && "px-2")}>
              <SidebarNav sections={sections} currentStage={currentStage} collapsed={collapsed} />
            </div>
            <div className={cn("border-t p-3", collapsed && "px-2")}>
              <button
                type="button"
                onClick={toggle}
                aria-label={collapsed ? "Extinde meniul" : "Restrânge meniul"}
                aria-expanded={!collapsed}
                className={cn(
                  "flex w-full items-center gap-3 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  collapsed && "justify-center px-0",
                )}
              >
                {collapsed ? <PanelLeftOpen className="size-4" aria-hidden="true" /> : <PanelLeftClose className="size-4" aria-hidden="true" />}
                {collapsed ? null : "Restrânge"}
              </button>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/85 px-3 backdrop-blur-md supports-[backdrop-filter]:bg-background/70 md:px-6">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger
                className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground md:hidden"
                aria-label="Deschide meniul"
              >
                <Menu className="size-5" aria-hidden="true" />
              </SheetTrigger>
              <SheetContent aria-describedby={undefined}>
                <SheetTitle className="sr-only">Meniu</SheetTitle>
                <div className="flex h-14 items-center px-4">
                  <Logo />
                </div>
                <div className="px-3 pb-3"><CompanySwitcher memberships={memberships} activeId={activeCompanyId} /></div>
                <div className="flex-1 overflow-y-auto px-3 pb-6">
                  <SidebarNav sections={sections} currentStage={currentStage} onNavigate={() => setOpen(false)} />
                </div>
              </SheetContent>
            </Sheet>
            <div className="min-w-0 flex-1">{search}</div>
            <div className="flex items-center gap-1">{headerRight}</div>
          </header>
          <main id="main" key={pathname} className="mx-auto w-full max-w-[1400px] flex-1 animate-slide-up px-4 py-6 md:px-8 md:py-8">
            {children}
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
