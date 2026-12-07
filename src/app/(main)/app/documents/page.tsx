import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fullName } from "@/lib/personnel-labels";
import { cn } from "@/lib/utils";
import { requireCompanyRole } from "@/lib/viewer";
import { listGenerated } from "@/server/hr-documents";
import { ageText, GeneratedStatusBadge } from "./status";

const VIEWS = [
  { key: "waiting", label: "Așteaptă copia semnată" },
  { key: "all", label: "Toate documentele generate" },
] as const;

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireCompanyRole(["hr"]);
  const sp = await searchParams;
  const view = sp.view === "all" ? "all" : "waiting";
  const rows = await listGenerated(viewer.companyId, view === "waiting" ? { status: ["generated", "awaiting_signature"] } : {});
  const now = new Date();
  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Documente"
        description="Documentele generate din modele. Fișierul se recreează la fiecare descărcare; după semnare, încărcați scanul ca să apară în dosarul angajatului."
      />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b" aria-label="Vizualizare">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={`/app/documents?view=${v.key}`}
            aria-current={view === v.key ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground", view === v.key && "border-primary font-medium text-primary")}
          >
            {v.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {view === "waiting" ? "Niciun document nu așteaptă copia semnată." : "Nu a fost generat încă niciun document."}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead>Angajat</TableHead>
                <TableHead>Stare</TableHead>
                <TableHead className="hidden md:table-cell">{view === "waiting" ? "Vechime" : "Generat"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const age = ageText(r.createdAt, now);
                const old = now.getTime() - r.createdAt.getTime() > 7 * 86_400_000;
                return (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link href={`/app/documents/${r.id}`} className="font-medium hover:underline">
                        {r.title}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {r.createdByName} · {r.templateVersion ? `model v${r.templateVersion}` : "model implicit"}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Link href={`/app/employees/${r.personId}?tab=documents`} className="hover:underline">
                        {fullName(r)}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <GeneratedStatusBadge status={r.status} />
                    </TableCell>
                    <TableCell className={cn("hidden md:table-cell", view === "waiting" && old && "font-medium text-destructive")}>
                      {view === "waiting" ? age : r.createdAt.toLocaleDateString("ro-RO", { timeZone: "Europe/Bucharest" })}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
