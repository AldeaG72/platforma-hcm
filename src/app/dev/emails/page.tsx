import { desc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { db } from "@/db/client";
import { devEmail } from "@/db/schema";
import { devMailboxEnabled, testMailbox } from "@/lib/email";
import { requirePlatformAdmin } from "@/lib/viewer";

// Development mailbox: shows invitation / password-reset emails that would have
// been sent. Disabled when SMTP is configured or in production.
export default async function DevEmailsPage() {
  await connection();
  if (!devMailboxEnabled()) notFound();
  if (testMailbox()) await requirePlatformAdmin();
  const emails = await db.select().from(devEmail).orderBy(desc(devEmail.createdAt)).limit(30);
  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-2xl font-semibold">Căsuța de email de test</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        Doar în dezvoltare. Emailurile nu pleacă nicăieri; apar aici, cele mai noi primele.
      </p>
      <div className="grid gap-4">
        {emails.length === 0 ? <p className="text-muted-foreground">Niciun email.</p> : null}
        {emails.map((e) => (
          <article key={e.id} className="rounded-lg border bg-card p-4" data-testid="dev-email">
            <div className="text-xs text-muted-foreground">
              {e.createdAt.toLocaleString("ro-RO", { timeZone: "Europe/Bucharest" })} · către <span data-testid="dev-email-to">{e.to}</span>
            </div>
            <h2 className="mb-3 font-medium">{e.subject}</h2>
            <div className="text-sm" dangerouslySetInnerHTML={{ __html: e.html }} />
          </article>
        ))}
      </div>
    </main>
  );
}
