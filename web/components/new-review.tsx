"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { reviewNewBusiness } from "@/lib/todo-actions";

export type NewListing = {
  id: string; name: string; suburb: string | null; price: string | null; turnover: string | null; profit: string | null;
  kinds: string | null; site: string; url: string | null; seen: string;
};

/**
 * Today's new businesses, one card at a time: Interested (on the Shortlist) or Not for us. The card flies right or left;
 * the arrow keys work too. At the end, a little celebration.
 */
export function NewReview({ items: given }: { items: NewListing[] }) {
  // Today's list as it was when the page opened: a refresh after each choice mustn't shift the cards under Tom.
  const [items] = useState(given);
  const [at, setAt] = useState(0);
  const [leaving, setLeaving] = useState<"right" | "left" | null>(null);
  const [counts, setCounts] = useState({ interested: 0, not: 0 });
  const [, start] = useTransition();
  const item = items[at];

  function choose(choice: "interested" | "not") {
    if (!item || leaving) return;
    setLeaving(choice === "interested" ? "right" : "left");
    setCounts((c) => ({ ...c, [choice]: c[choice] + 1 }));
    start(() => { void reviewNewBusiness(item.id, choice, item.name); });
    setTimeout(() => { setLeaving(null); setAt((n) => n + 1); }, 380);
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === "ArrowRight") choose("interested");
      if (e.key === "ArrowLeft") choose("not");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  if (!item) {
    return (
      <div className="nr-done">
        <span className="nr-burst" aria-hidden="true">{Array.from({ length: 14 }, (_, k) => <i key={k} style={{ "--k": k } as React.CSSProperties} />)}</span>
        <b>{items.length ? "All reviewed for today. Nice work!" : "Nothing new to review. Back tomorrow with the new ones."}</b>
        {items.length ? <span className="lsub">{counts.interested} on your Shortlist, {counts.not} not for us.</span> : null}
      </div>
    );
  }
  return (
    <div className="nr">
      <div className="nr-progress" aria-label={`${at + 1} of ${items.length}`}>
        <span style={{ width: `${(at / items.length) * 100}%` }} />
      </div>
      <div className={`nr-card${leaving ? ` fly-${leaving}` : ""}`} key={item.id}>
        <span className="lsub">{at + 1} of {items.length} · {item.site} · new {item.seen}</span>
        <Link className="nr-name" href={`/b/${encodeURIComponent(item.id)}`} target="_blank">{item.name}</Link>
        <span className="nr-facts">
          {item.suburb ? <span>{item.suburb}</span> : null}
          {item.price ? <span>{item.price}</span> : null}
          {item.turnover ? <span>Turnover {item.turnover}</span> : null}
          {item.profit ? <span>Profit {item.profit}</span> : null}
        </span>
        {item.kinds ? <span className="lsub">{item.kinds}</span> : null}
        {item.url ? <a className="lsub" href={item.url} target="_blank" rel="noreferrer">Open the listing</a> : null}
      </div>
      <div className="nr-buttons">
        <button type="button" className="nr-no" onClick={() => choose("not")}>Not for us <kbd>←</kbd></button>
        <button type="button" className="nr-yes" onClick={() => choose("interested")}>Interested <kbd>→</kbd></button>
      </div>
      <span className="lsub">Interested puts it on your Shortlist. Every choice teaches the agent what you like.</span>
    </div>
  );
}
