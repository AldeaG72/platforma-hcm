import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-2xl font-semibold">Pagina nu există</h1>
      <p className="text-muted-foreground">Verificați adresa sau reveniți la pagina principală.</p>
      <Link href="/" className="text-primary hover:underline">
        Înapoi la pagina principală
      </Link>
    </main>
  );
}
