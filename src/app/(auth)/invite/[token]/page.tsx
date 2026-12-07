import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { findInvitation } from "@/lib/invitations";
import { AcceptInvitationForm } from "./accept-form";

export const metadata: Metadata = { title: "Activare cont" };

const REASONS = {
  not_found: "Linkul de invitație nu este valid.",
  expired: "Linkul de invitație a expirat. Cereți persoanei care v-a invitat să trimită o invitație nouă.",
  used: "Această invitație a fost deja folosită. Vă puteți autentifica cu parola aleasă.",
};

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findInvitation(token);
  if (!found.ok) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Activare cont</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Alert variant="destructive">{REASONS[found.reason]}</Alert>
          <Link href="/login" className="text-center text-sm text-primary hover:underline">
            Mergi la autentificare
          </Link>
        </CardContent>
      </Card>
    );
  }
  return <AcceptInvitationForm token={token} name={found.user.name} email={found.user.email} />;
}
