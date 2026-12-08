import Link from "next/link";
import { notFound } from "next/navigation";
import { AckReader } from "@/components/ack/ack-reader";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { MIN_READ_SECONDS } from "@/lib/acknowledgements";
import { leaveActorOf, requireCompanyRole } from "@/lib/viewer";
import { openAckDocument } from "@/server/acknowledgements";

export const metadata = { title: "Document de luat la cunoștință" };

const when = new Intl.DateTimeFormat("ro-RO", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Bucharest" });

export default async function AckReadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const viewer = await requireCompanyRole(["employee"]);
  const doc = await openAckDocument(await leaveActorOf(viewer), id);
  if (!doc) notFound();
  return (
    <div className="grid gap-4">
      <PageHeader
        title={doc.document.title}
        description={`${doc.document.kindLabel} · versiunea ${doc.version.version}${doc.document.description ? ` · ${doc.document.description}` : ""}`}
        actions={
          <Link href="/app/me/documents" className="text-sm text-primary hover:underline">
            Documentele mele
          </Link>
        }
      />
      {doc.version.note ? <Alert>Ce s-a schimbat în această versiune: {doc.version.note}</Alert> : null}
      {doc.acknowledgedAt ? (
        <Alert variant="success">Ați luat la cunoștință această versiune pe {when.format(doc.acknowledgedAt)}.</Alert>
      ) : (
        <p className="text-sm text-muted-foreground">Parcurgeți toate paginile. Butonul „Am luat la cunoștință” devine activ după ce ați ajuns la ultima pagină și ați stat cel puțin {MIN_READ_SECONDS} de secunde pe document.</p>
      )}
      {doc.acknowledgedAt ? (
        <div className="grid gap-3">
          {Array.from({ length: doc.version.pageCount }, (_, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={`/app/acknowledgements/pages/${doc.version.id}/${i}`} alt={`Pagina ${i + 1}`} loading="lazy" className="mx-auto w-full max-w-3xl rounded border bg-white shadow-sm" />
          ))}
        </div>
      ) : <AckReader versionId={doc.version.id} pageCount={doc.version.pageCount} initial={doc.reading} title={doc.document.title} />}
    </div>
  );
}
