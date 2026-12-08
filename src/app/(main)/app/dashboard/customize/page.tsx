import Link from "next/link";
import { CustomizeForm } from "@/components/dashboard/customize-form";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { getLayout } from "@/server/dashboard";
import { resetDashboardAction, saveDashboardAction } from "./actions";

export const metadata = { title: "Personalizează panoul" };

const SOURCE = { user: "Panoul dvs. personalizat.", company: "Folosiți panoul implicit al firmei.", platform: "Folosiți panoul implicit al platformei." };

export default async function CustomizeDashboardPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const actor = await leaveActorOf(await requireCompanyRole(["hr"]));
  const layout = await getLayout(actor);
  const sp = await searchParams;
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader
        title="Personalizează panoul"
        description={`Bifați elementele, ordonați-le (trageți cu mouse-ul sau folosiți săgețile) și alegeți tipul de grafic. ${SOURCE[layout.source]} Panoul implicit al firmei apare la utilizatorii HR care nu și-au personalizat panoul.`}
        actions={
          <Link href="/app" className="text-sm text-primary hover:underline">
            Înapoi la panou
          </Link>
        }
      />
      {sp.saved === "company" ? <Alert variant="success">Panoul implicit al firmei a fost salvat.</Alert> : null}
      <Card>
        <CardContent className="pt-6">
          <CustomizeForm layout={layout} action={saveDashboardAction} />
        </CardContent>
      </Card>
      {layout.source === "user" ? (
        <form action={resetDashboardAction}>
          <Button type="submit" variant="ghost" size="sm">
            Renunță la panoul meu și folosește panoul implicit
          </Button>
        </form>
      ) : null}
    </div>
  );
}
