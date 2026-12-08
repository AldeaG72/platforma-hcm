import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/payroll/forms";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requirePlatformAdmin } from "@/lib/viewer";
import { listCompanies } from "@/server/companies";
import { listProviders } from "@/server/providers";
import { addProviderUserAction, createProviderAction, linkClientAction, removeProviderUserAction, unlinkClientAction } from "./actions";

export const metadata = { title: "Furnizori payroll" };

const STATUS: Record<string, string> = { invited: "invitat", active: "activ", blocked: "blocat", deactivated: "dezactivat" };

/** Platform admin: payroll providers, their users and their client companies (SPEC §2.4). */
export default async function ProvidersPage() {
  await requirePlatformAdmin();
  const [providers, companies] = await Promise.all([listProviders(), listCompanies()]);
  const linked = new Set(providers.flatMap((p) => p.clients.map((c) => c.companyId)));
  const free = companies.filter((c) => !linked.has(c.id));
  return (
    <div className="grid min-w-0 gap-4">
      <PageHeader title="Furnizori payroll" description="Firmele externe de salarizare: utilizatorii lor (cu autentificare în doi pași) și firmele client pe care le servesc. O firmă are cel mult un furnizor." />
      {providers.map((p) => (
        <Card key={p.id}>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{p.name}</CardTitle>
            <CardDescription>{p.cui ? `CUI ${p.cui}` : "CUI necompletat"}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-2">
            <section className="grid content-start gap-2">
              <h3 className="text-sm font-medium">Utilizatori</h3>
              {p.users.length ? (
                <ul className="grid gap-1 text-sm">
                  {p.users.map((u) => (
                    <li key={u.userId} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {u.name} <span className="text-muted-foreground">{u.email}</span> <Badge variant="outline">{STATUS[u.status] ?? u.status}</Badge>
                      </span>
                      <ActionButton action={removeProviderUserAction.bind(null, p.id, u.userId)} variant="ghost" confirm={`Scoateți pe ${u.name} de la ${p.name}?`}>
                        Scoate
                      </ActionButton>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Niciun utilizator.</p>
              )}
              <ActionForm action={addProviderUserAction.bind(null, p.id)} submit="Adaugă și invită" variant="outline">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input name="name" placeholder="Nume și prenume" aria-label="Nume și prenume" />
                  <Input name="email" type="email" placeholder="Email" aria-label="Email" />
                </div>
              </ActionForm>
            </section>
            <section className="grid content-start gap-2">
              <h3 className="text-sm font-medium">Firme client</h3>
              {p.clients.length ? (
                <ul className="grid gap-1 text-sm">
                  {p.clients.map((c) => (
                    <li key={c.companyId} className="flex items-center justify-between gap-2">
                      {c.name}
                      <ActionButton action={unlinkClientAction.bind(null, c.companyId)} variant="ghost" confirm={`Scoateți firma ${c.name} de la ${p.name}? Furnizorul nu o mai vede.`}>
                        Scoate
                      </ActionButton>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nicio firmă client.</p>
              )}
              {free.length ? (
                <ActionForm action={linkClientAction.bind(null, p.id)} submit="Asociază" variant="outline" inline>
                  <NativeSelect name="companyId" aria-label={`Firmă client pentru ${p.name}`} defaultValue="" className="min-w-48">
                    <option value="">alegeți firma…</option>
                    {free.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </ActionForm>
              ) : null}
            </section>
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Furnizor nou</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={createProviderAction} submit="Creează furnizorul">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="pv-name">Denumire *</Label>
                <Input id="pv-name" name="name" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pv-cui">CUI</Label>
                <Input id="pv-cui" name="cui" />
              </div>
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
