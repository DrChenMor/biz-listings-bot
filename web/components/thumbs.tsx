"use client";

import { ThumbsDown, ThumbsUp, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Said } from "@/lib/feedback-key";

/**
 * Thumbs up or down, everywhere on the desk. One tap saves it. A thumbs down asks what's off, a thumbs up offers "Say
 * why". Once it's given it shrinks to one faint thumb: tap that to change it (Chen, 28 Dec).
 */
export function Thumbs({ about, label, hint = "What's off?", said, save, words = false }: {
  about: string; label?: string; hint?: string; said: Said | null; words?: boolean;
  save: (good: boolean, why: string | null, id?: number) => Promise<{ id?: number; go?: string | null }>;
}) {
  const router = useRouter();
  const [now, setNow] = useState<Said | null>(said);
  const [mode, setMode] = useState<"quiet" | "fresh" | "open">("quiet");
  const [failed, setFailed] = useState(false);
  const [busy, start] = useTransition();

  const send = (good: boolean, why: string | null, next: "quiet" | "fresh" | "open") => {
    const before = now;
    setNow({ id: now?.id, good, why });
    setMode(next);
    setFailed(false);
    start(async () => {
      try {
        const done = await save(good, why, before?.id);
        setNow({ id: done.id ?? before?.id, good, why });
        if (done.go) router.push(done.go);
      } catch {
        setNow(before);
        setMode(why ? "open" : "quiet");
        setFailed(true);
      }
    });
  };
  // Tapping the thumb he already gave keeps his words; the other one starts fresh.
  const tap = (good: boolean) => (now?.good === good ? setMode(good ? "fresh" : "open") : send(good, null, good ? "fresh" : "open"));

  if (now && mode !== "open") {
    const Icon = now.good ? ThumbsUp : ThumbsDown;
    return (
      <span className="th">
        {label ? <span className="th-label">{label}</span> : null}
        <button type="button" className={`th-btn done ${now.good ? "up" : "down"}`} onClick={() => setMode("open")}
          aria-label={`You gave ${about} a thumbs ${now.good ? "up" : "down"}. Change it`} title={now.why ?? "Tap to change it or say why"}><Icon aria-hidden="true" /></button>
        {words && now.why ? <span className="th-words">{now.why}</span> : null}
        {mode === "fresh" && !now.why ? <button type="button" className="th-link" onClick={() => setMode("open")}>Say why</button> : null}
      </span>
    );
  }
  return (
    <span className="th">
      {label ? <span className="th-label">{label}</span> : null}
      <button type="button" className={`th-btn up${now?.good ? " on" : ""}`} aria-pressed={now?.good === true} disabled={busy} onClick={() => tap(true)} aria-label={`Thumbs up for ${about}`} title="This is good"><ThumbsUp aria-hidden="true" /></button>
      <button type="button" className={`th-btn down${now && !now.good ? " on" : ""}`} aria-pressed={now?.good === false} disabled={busy} onClick={() => tap(false)} aria-label={`Thumbs down for ${about}`} title="Something's off"><ThumbsDown aria-hidden="true" /></button>
      {now && mode === "open" ? (
        <form className="th-why" onSubmit={(e) => {
          e.preventDefault();
          const why = String(new FormData(e.currentTarget).get("why") ?? "").trim();
          if (why && why !== now.why) send(now.good, why, "quiet"); else setMode("quiet");
        }}>
          <input className="input" name="why" autoFocus maxLength={300} defaultValue={now.why ?? ""} placeholder={now.good ? "What works well?" : hint} aria-label={now.good ? "What works well?" : hint} />
          <button type="submit" className="btn primary" disabled={busy}>Save</button>
          <button type="button" className="th-btn" onClick={() => setMode("quiet")} aria-label="Close without words"><X aria-hidden="true" /></button>
        </form>
      ) : null}
      {failed ? <span className="th-words" role="alert">That didn&apos;t save. Try again.</span> : null}
    </span>
  );
}
