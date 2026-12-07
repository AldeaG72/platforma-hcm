import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { CompanyForm } from "@/components/company/company-form";
import { PageHeader } from "@/components/page-header";
import { ActiveBadge, UserStatusBadge } from "@/components/status-badges";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePlatformAdmin } from "@/lib/viewer";
import { getCompany, listCompanyUsers } from "@/server/companies";
import { inviteHrAction, removeHrAction, resendInvitationAction, setCompanyActiveAction, updateCompanyAction } from "../../actions";
import { InviteHrForm } from "./invite-form";

export const metadata: Metadata = { title: "Firmă" };

export default async function CompanyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  await requirePlatformAdmin();
  const { id } = await params;
  const { created } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const company = await getCompany({ platformAdmin: true }, id);
  if (!company) notFound();
  const users = await listCompanyUsers({ platformAdmin: true }, id);
  const hrUsers = users.filter((u) => u.roles.includes("hr"));

  return (
    <div className="grid max-w-4xl gap-6">
      <PageHeader
        title={company.name}
        description={
          <span className="flex items-center gap-2">
            CUI {company.cui} <ActiveBadge active={company.isActive} />
          </span>
        }
        actions={
          <>
            <Link href="/admin/companies" className="self-center text-sm text-muted-foreground hover:underline">
              ← Toate firmele
            </Link>
            <ActionButton
              action={setCompanyActiveAction.bind(null, company.id, !company.isActive)}
              confirm={company.isActive ? "Dezactivați firma? Utilizatorii ei nu vor mai avea acces." : undefined}
              variant={company.isActive ? "outline" : "secondary"}
            >
              {company.isActive ? "Dezactivează firma" : "Reactivează firma"}
            </ActionButton>
          </>
        }
      />
      {created ? <Alert variant="success">Firma a fost creată. Invitați acum primul utilizator HR.</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Utilizatori HR</CardTitle>
          <CardDescription>
            Primesc un link de invitație valabil 48 de ore. La prima autentificare își activează verificarea în doi pași.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          {hrUsers.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nume</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Stare</TableHead>
                  <TableHead>2FA</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {hrUsers.map((u) => (
                  <TableRow key={u.userId}>
                    <TableCell className="font-medium">{u.name}</TableCell>
                    <TableCell>{u.email}</TableCell>
                    <TableCell>
                      <UserStatusBadge status={u.status} />
                    </TableCell>
                    <TableCell>{u.twoFactorEnabled ? <Badge variant="success">Da</Badge> : <Badge variant="secondary">Nu</Badge>}</TableCell>
                    <TableCell className="flex justify-end gap-2">
                      {u.status === "invited" ? (
                        <ActionButton action={resendInvitationAction.bind(null, u.userId, company.name)}>Retrimite invitația</ActionButton>
                      ) : null}
                      <ActionButton
                        action={removeHrAction.bind(null, company.id, u.userId)}
                        confirm={`Retrageți rolul HR pentru ${u.name}?`}
                        variant="ghost"
                      >
                        Retrage rolul
                      </ActionButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">Niciun utilizator HR încă.</p>
          )}
          <InviteHrForm action={inviteHrAction.bind(null, company.id)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Datele firmei</CardTitle>
        </CardHeader>
        <CardContent>
          <CompanyForm action={updateCompanyAction.bind(null, company.id)} defaults={company} submitLabel="Salvează" />
        </CardContent>
      </Card>
    </div>
  );
}
