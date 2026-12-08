import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { PageHeader } from "@/components/page-header";
import { UserStatusBadge } from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePlatformAdmin } from "@/lib/viewer";
import { listAllUsers } from "@/server/users";
import { resendInvitationAction, setUserBlockedAction } from "../actions";

export const metadata: Metadata = { title: "Utilizatori" };

const ROLE = { hr: "HR", employee: "Angajat", manager: "Manager" } as Record<string, string>;

export default async function AdminUsersPage() {
  const viewer = await requirePlatformAdmin();
  const users = await listAllUsers();
  return (
    <>
      <PageHeader
        title="Utilizatori"
        description="Toate conturile din platformă. Utilizatorii HR se invită din pagina firmei."
      />
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nume</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Roluri</TableHead>
              <TableHead>Stare</TableHead>
              <TableHead>2FA</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.name}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {u.isPlatformAdmin ? <Badge>Administrator platformă</Badge> : null}
                    {u.companies.map((c) => (
                      <Link key={`${c.companyId}-${c.role}`} href={`/admin/companies/${c.companyId}`}>
                        <Badge variant="outline">
                          {ROLE[c.role] ?? c.role} · {c.companyName}
                        </Badge>
                      </Link>
                    ))}
                    {u.providers.map((p) => (
                      <Link key={p.providerId} href="/admin/providers">
                        <Badge variant="outline">Furnizor payroll · {p.providerName}</Badge>
                      </Link>
                    ))}
                  </div>
                </TableCell>
                <TableCell>
                  <UserStatusBadge status={u.status} />
                </TableCell>
                <TableCell>{u.twoFactorEnabled ? "Da" : "Nu"}</TableCell>
                <TableCell>
                  <div className="flex justify-end gap-2">
                    {u.status === "invited" ? (
                      <ActionButton action={resendInvitationAction.bind(null, u.id, u.companies[0]?.companyName ?? null)}>
                        Retrimite invitația
                      </ActionButton>
                    ) : null}
                    {u.id !== viewer.user.id ? (
                      u.status === "blocked" ? (
                        <ActionButton action={setUserBlockedAction.bind(null, u.id, false)}>Deblochează</ActionButton>
                      ) : (
                        <ActionButton
                          action={setUserBlockedAction.bind(null, u.id, true)}
                          confirm={`Blocați contul ${u.email}? Sesiunile deschise se închid imediat.`}
                          variant="ghost"
                        >
                          Blochează
                        </ActionButton>
                      )
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
