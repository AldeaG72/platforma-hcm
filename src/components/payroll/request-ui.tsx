import { ActionForm } from "@/components/payroll/forms";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/input";
import { REQUEST_STATUS_LABELS, type RequestStatus } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import { requestMessageAction, type Scope } from "@/app/(main)/payroll-actions";

export const when = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

export function RequestStatusBadge({ status }: { status: string }) {
  const s = status as RequestStatus;
  const variant = s === "done" ? "success" : s === "rejected" || s === "cancelled" ? "secondary" : s === "new" || s === "to_check" || s === "to_sign" ? "warning" : "outline";
  return <Badge variant={variant}>{REQUEST_STATUS_LABELS[s] ?? status}</Badge>;
}

const ROLE = { employee: "Angajat", hr: "HR", provider: "Furnizor payroll" } as Record<string, string>;

type Event = { id: string; action: string; toStatus: string | null; message: string | null; byName: string; byRole: string; createdAt: Date };

/** History of a request: status changes and messages between HR and the provider. */
export function RequestHistory({ events, scope, requestId }: { events: Event[]; scope?: Scope; requestId?: string }) {
  return (
    <div className="grid gap-3">
      <ol className="grid gap-2">
        {events.map((e) => (
          <li key={e.id} className={cn("rounded-md border p-2 text-sm", e.action === "message" ? "bg-primary/5" : "bg-muted/30")}>
            <p className="text-xs text-muted-foreground">
              {when.format(e.createdAt)} · {e.byName} ({ROLE[e.byRole] ?? e.byRole})
              {e.toStatus && e.action !== "message" ? ` · ${REQUEST_STATUS_LABELS[e.toStatus as RequestStatus] ?? e.toStatus}` : ""}
            </p>
            {e.message ? <p className="whitespace-pre-line">{e.message}</p> : null}
          </li>
        ))}
      </ol>
      {scope && requestId ? (
        <ActionForm action={requestMessageAction.bind(null, scope, requestId)} submit="Adaugă mesajul" variant="outline">
          <Label htmlFor="req-msg">Mesaj {scope.kind === "hr" ? "pentru furnizor" : "pentru HR"}</Label>
          <Textarea id="req-msg" name="body" rows={2} />
        </ActionForm>
      ) : null}
    </div>
  );
}
