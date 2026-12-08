"use client";

import { RotateCw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";

/** A friendly message instead of a broken page; the details stay in the server logs. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
      <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <TriangleAlert className="size-6" aria-hidden="true" />
      </span>
      <h1 className="text-xl font-semibold">Ceva nu a mers cum trebuia</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Pagina nu a putut fi afișată. Încercați din nou; dacă problema se repetă, spuneți-ne codul de mai jos.
      </p>
      {error.digest ? <code className="mt-3 rounded bg-muted px-2 py-1 text-xs text-muted-foreground">Cod: {error.digest}</code> : null}
      <div className="mt-6 flex gap-2">
        <Button onClick={reset}>
          <RotateCw aria-hidden="true" /> Încearcă din nou
        </Button>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Mergi la început
        </Link>
      </div>
    </div>
  );
}
