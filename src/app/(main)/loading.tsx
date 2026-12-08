import { Skeleton } from "@/components/ui/skeleton";

/** Shown while a page loads: the outline of a header, a row of cards and a table. */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="grid gap-6">
      <span className="sr-only">Se încarcă…</span>
      <div className="flex items-end justify-between gap-4">
        <div className="grid gap-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
        <Skeleton className="h-9 w-36" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="grid gap-4 rounded-xl border bg-card p-5">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-8 w-16" />
          </div>
        ))}
      </div>
      <div className="grid gap-3 rounded-xl border bg-card p-5">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-5" style={{ width: `${90 - i * 7}%` }} />
        ))}
      </div>
    </div>
  );
}
