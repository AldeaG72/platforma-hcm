import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ResetPasswordForm } from "./reset-form";

export const metadata: Metadata = { title: "Parolă nouă" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  if (!token || error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Link invalid</CardTitle>
        </CardHeader>
        <CardContent>
          <Alert variant="destructive">Linkul de resetare nu este valid sau a expirat. Cereți unul nou din pagina „Am uitat parola”.</Alert>
        </CardContent>
      </Card>
    );
  }
  return <ResetPasswordForm token={token} />;
}
