import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPrivileged } from "@/lib/access";
import { requireViewer } from "@/lib/viewer";
import { ChangePasswordForm, DisableTwoFactorForm, TwoFactorSetup } from "./forms";

export const metadata: Metadata = { title: "Securitatea contului" };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ setup?: string; enabled?: string }> }) {
  const viewer = await requireViewer({ allowMissing2fa: true });
  const { enabled } = await searchParams;
  const privileged = isPrivileged(viewer.user.isPlatformAdmin, viewer.memberships);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Securitatea contului" description={viewer.user.email} />
      {viewer.needsSecondFactor ? (
        <Alert variant="warning" className="mb-6">
          Rolul dumneavoastră are acces la date personale ale angajaților, de aceea verificarea în doi pași este obligatorie.
          Activați-o mai jos pentru a continua.
        </Alert>
      ) : null}
      {enabled ? (
        <Alert variant="success" className="mb-6">
          Verificarea în doi pași este activă. Păstrați codurile de rezervă într-un loc sigur.
        </Alert>
      ) : null}
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Verificare în doi pași
              {viewer.user.twoFactorEnabled ? <Badge variant="success">Activă</Badge> : <Badge variant="warning">Inactivă</Badge>}
            </CardTitle>
            <CardDescription>
              La autentificare, pe lângă parolă, introduceți un cod generat de o aplicație de pe telefon (de exemplu Google
              Authenticator sau Microsoft Authenticator).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {viewer.user.twoFactorEnabled ? (
              privileged ? (
                <p className="text-sm text-muted-foreground">Obligatorie pentru rolul dumneavoastră; nu poate fi dezactivată.</p>
              ) : (
                <DisableTwoFactorForm />
              )
            ) : (
              <TwoFactorSetup />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Schimbarea parolei</CardTitle>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
