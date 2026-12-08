"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { HEARTBEAT_SECONDS } from "@/lib/acknowledgements";
import { ackHeartbeatAction, acknowledgeAction } from "@/app/(main)/app/acknowledgements/actions";

type Reading = { pagesSeen: number[]; secondsSpent: number; pageCount: number; ready: boolean; missing: string[] };

/**
 * Reading screen (SPEC §6.8): the pages one under the other; a page counts as
 * read once most of it was on screen. While the tab is visible the browser sends
 * a heartbeat every few seconds; the server counts the time and decides when the
 * button becomes active.
 */
export function AckReader({ versionId, pageCount, initial, title }: { versionId: string; pageCount: number; initial: Reading; title: string }) {
  const router = useRouter();
  const [reading, setReading] = useState<Reading>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const seen = useRef(new Set<number>(initial.pagesSeen));
  const unsent = useRef(new Set<number>());
  const refs = useRef<(HTMLImageElement | null)[]>([]);

  const beat = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    const pages = [...unsent.current];
    unsent.current.clear();
    const res = await ackHeartbeatAction(versionId, pages);
    if (res) setReading(res);
    else setError("Documentul nu mai este disponibil sau a apărut o versiune nouă. Reîncărcați pagina.");
  }, [versionId]);

  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const i = Number((e.target as HTMLElement).dataset.page);
          if (e.isIntersecting && !seen.current.has(i)) {
            seen.current.add(i);
            unsent.current.add(i);
          }
        }
      },
      { threshold: 0.6 },
    );
    refs.current.forEach((el) => el && obs.observe(el));
    void beat();
    const timer = setInterval(() => void beat(), HEARTBEAT_SECONDS * 1000);
    const onVisible = () => document.visibilityState === "visible" && void beat();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      obs.disconnect();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [beat]);

  const confirm = () =>
    start(async () => {
      await beat();
      const res = await acknowledgeAction(versionId);
      if (res.ok) router.refresh();
      else setError(res.message);
    });

  return (
    <div className="grid gap-4">
      <div className="grid gap-3">
        {Array.from({ length: pageCount }, (_, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            data-page={i}
            src={`/app/acknowledgements/pages/${versionId}/${i}`}
            alt={`${title} – pagina ${i + 1} din ${pageCount}`}
            className="mx-auto w-full max-w-3xl rounded border bg-white shadow-sm"
            loading={i < 2 ? "eager" : "lazy"}
          />
        ))}
      </div>
      <div className="sticky bottom-0 z-10 grid gap-2 rounded-t-lg border bg-background/95 p-3 shadow-lg backdrop-blur sm:flex sm:items-center sm:justify-between">
        <p className="text-sm" aria-live="polite" data-testid="ack-progress">
          Pagini parcurse: {reading.pagesSeen.length} din {reading.pageCount} · timp pe document: {reading.secondsSpent} s
          {reading.ready ? "" : ` · ${reading.missing.join(", ")}`}
        </p>
        <Button onClick={confirm} disabled={!reading.ready || pending}>
          <CheckCircle2 className="size-4" /> {pending ? "Se salvează…" : "Am luat la cunoștință"}
        </Button>
      </div>
      {error ? <Alert variant="destructive">{error}</Alert> : null}
    </div>
  );
}
