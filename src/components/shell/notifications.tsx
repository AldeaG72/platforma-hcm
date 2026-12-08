import { Bell } from "lucide-react";
import Link from "next/link";
import type { Alert } from "@/lib/alerts";
import { leaveActorOf, type Viewer } from "@/lib/viewer";
import { hrAlerts, managerAlerts } from "@/server/alerts";
import { NotificationsMenu } from "./notifications-menu";

/** The bell in the header: the alerts of the active company (HR) or of the team (manager). */
export async function Notifications({ viewer }: { viewer: Viewer }) {
  const active = viewer.activeCompany;
  if (!active) return null;
  const isHr = active.roles.includes("hr");
  const isManager = active.roles.includes("manager");
  if (!isHr && !isManager) return null;
  let alerts: Alert[] = [];
  try {
    const actor = await leaveActorOf({ ...viewer, companyId: active.companyId });
    alerts = isHr ? await hrAlerts(actor) : await managerAlerts(actor);
  } catch {
    return <NotificationsFallback href={isHr ? "/app/alerts" : "/app/team/alerts"} />;
  }
  const order = { danger: 0, warning: 1, info: 2 } as const;
  const top = [...alerts].sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 6);
  return <NotificationsMenu alerts={top} total={alerts.length} urgent={alerts.filter((a) => a.severity === "danger").length} allHref={isHr ? "/app/alerts" : "/app/team/alerts"} />;
}

export function NotificationsFallback({ href = "/app/alerts" }: { href?: string }) {
  return (
    <Link href={href} aria-label="Alerte" className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
      <Bell className="size-4" aria-hidden="true" />
    </Link>
  );
}
