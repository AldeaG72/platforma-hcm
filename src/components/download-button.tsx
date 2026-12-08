import { Download, Eye, Printer } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Every download in the platform looks the same: a framed button with an icon,
 * visible without hovering (product owner, 2026-12-08). Plain <a>, so the browser
 * downloads the file and Next does not prefetch the route.
 */
const ICONS = { download: Download, view: Eye, print: Printer };

export function DownloadButton({
  href,
  children,
  icon = "download",
  size = "sm",
  primary = false,
  subtle = false,
  newTab = false,
  className,
  title,
}: {
  href: string;
  children: ReactNode;
  icon?: keyof typeof ICONS;
  size?: "sm" | "default";
  /** The main action of the page: filled instead of framed. */
  primary?: boolean;
  /** Neutral frame, for secondary exports next to other content (dashboard cards). */
  subtle?: boolean;
  newTab?: boolean;
  className?: string;
  title?: string;
}) {
  const Icon = ICONS[icon];
  return (
    <a
      href={href}
      title={title}
      {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0",
        size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm",
        primary
            ? "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90"
            : subtle
              ? "border bg-card text-muted-foreground shadow-xs hover:bg-muted hover:text-foreground"
              : "border border-primary/35 bg-primary/5 text-primary hover:bg-primary/10",
        className,
      )}
    >
      <Icon aria-hidden="true" />
      {children}
    </a>
  );
}
