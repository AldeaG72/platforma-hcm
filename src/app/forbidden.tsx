import Link from "next/link";

export default function Forbidden() {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-2xl font-semibold">Acces interzis</h1>
      <p className="text-muted-foreground">Nu aveți drepturi pentru această pagină sau acțiune.</p>
      <Link href="/" className="text-primary hover:underline">
        Înapoi la pagina principală
      </Link>
    </main>
  );
}
