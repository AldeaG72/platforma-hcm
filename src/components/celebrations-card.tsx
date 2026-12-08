import { Cake, PartyPopper } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { celebrationText, type Celebration } from "@/lib/celebrations";
import { cn } from "@/lib/utils";

const DAY = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", timeZone: "UTC" });
const when = (date: string, today: string) => (date === today ? "Azi" : DAY.format(new Date(`${date}T00:00:00Z`)));

/** Birthdays and work anniversaries of colleagues who agreed to show them. */
export function CelebrationsCard({ items, today, className }: { items: Celebration[]; today: string; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2">
          <PartyPopper className="size-4 text-primary" aria-hidden="true" /> Aniversări
        </CardTitle>
        <CardDescription>Colegii care au fost de acord să apară aici.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((c) => (
            <li key={`${c.personId}-${c.kind}`} className="flex items-center gap-3">
              <Avatar name={c.name} className="size-8 text-xs" />
              <div className="min-w-0 text-sm">
                <div className="truncate font-medium">{c.name}</div>
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {c.kind === "birthday" ? <Cake className="size-3.5" aria-hidden="true" /> : null}
                  <span className={cn(c.date === today && "font-semibold text-primary")}>{when(c.date, today)}</span> · {celebrationText(c)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
