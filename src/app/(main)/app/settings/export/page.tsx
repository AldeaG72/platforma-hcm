import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { requireCompanyRole } from "@/lib/viewer";

export const metadata = { title: "Setări – export complet" };

/** Full company export (SPEC §6.21). */
export default async function CompanyExportPage() {
  await requireCompanyRole(["hr"]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Export complet al firmei</CardTitle>
        <CardDescription>
          O arhivă ZIP cu: un fișier Excel în structura importului (persoane, contracte, persoane în întreținere, evenimente – se poate reimporta), confirmările documentelor de luat la cunoștință și toate documentele din dosarele angajaților, câte un folder pe
          angajat. Exportul este înregistrat în jurnal.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p>
          Arhiva conține date personale (CNP-uri, salarii, acte). Descărcați-o doar pe un calculator de încredere și ștergeți-o când nu mai este necesară. După export, contul firmei poate fi dezactivat de administratorul platformei; datele se
          șterg după termenul stabilit în contract (de confirmat).
        </p>
        <a href="/app/settings/export/download" className={buttonVariants({ className: "justify-self-start" })} data-testid="company-export">
          Descarcă exportul complet (ZIP)
        </a>
      </CardContent>
    </Card>
  );
}
