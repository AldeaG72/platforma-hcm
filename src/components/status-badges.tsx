import { Badge } from "@/components/ui/badge";

const USER_STATUS: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "secondary" }> = {
  active: { label: "Activ", variant: "success" },
  invited: { label: "Invitat", variant: "warning" },
  blocked: { label: "Blocat", variant: "destructive" },
  deactivated: { label: "Dezactivat", variant: "secondary" },
};

export function UserStatusBadge({ status }: { status: string }) {
  const s = USER_STATUS[status] ?? { label: status, variant: "secondary" as const };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export function ActiveBadge({ active }: { active: boolean }) {
  return active ? <Badge variant="success">Activă</Badge> : <Badge variant="secondary">Inactivă</Badge>;
}
