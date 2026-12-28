"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import type { CardFace, Group } from "@/lib/deal-cards";
import { tone } from "@/lib/stage-look";

export type DealCard = CardFace & {
  id: string; name: string; stage: string | null; href: string | null; more: number;
  /** The first task's button on the closed card: a link, or with no address, one that opens the card. */
  go: { label: string; href: string | null; outside: boolean } | null;
  /** The answers to the question, when that's what the card asks. */
  buttons: ReactNode;
  body: ReactNode;
};

const GROUPS: { key: Group; label: string; none: string }[] = [
  { key: "you", label: "Needs you", none: "Nothing needs you right now." },
  { key: "agents", label: "Agents on it", none: "No agent has a job right now." },
  { key: "waiting", label: "Waiting", none: "Nobody's keeping you waiting." },
];

/**
 * The Dashboard: one small closed card a business. Its stage, its name, one line, and who has it. A tap opens it in
 * place, across the row, with the status and the buttons; everything else stays small.
 */
export function DealCards({ cards }: { cards: DealCard[] }) {
  const count = (g: Group) => cards.filter((c) => c.group === g).length;
  const [picked, setPicked] = useState<Group | null>(null);
  const shown = picked ?? GROUPS.find((g) => count(g.key))?.key ?? "you";
  const [open, setOpen] = useState<string | null>(null);

  // The browser morphs the cards from where they were to where they go. Without that, or with motion turned off, it just opens.
  function change(go: () => void) {
    const doc = document as Document & { startViewTransition?: (run: () => void) => unknown };
    if (!doc.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) go();
    else doc.startViewTransition(() => flushSync(go));
  }

  const mine = cards.filter((c) => c.group === shown);
  return (
    <div className="dcs">
      <div className="dc-tabs" role="tablist" aria-label="Businesses">
        {GROUPS.map((g) => (
          <button key={g.key} type="button" role="tab" aria-selected={shown === g.key} className={shown === g.key ? "on" : ""} onClick={() => change(() => { setPicked(g.key); setOpen(null); })}>
            {g.label}<span>{count(g.key)}</span>
          </button>
        ))}
      </div>
      {mine.length ? (
        <ul className="dc-grid">
          {mine.map((c, i) => {
            const isOpen = open === c.id;
            return (
              <li key={c.id} className={`dc${isOpen ? " open" : ""}`} style={{ "--tone": tone(c.stage), viewTransitionName: `dc-${shown}-${i}` } as React.CSSProperties}>
                <button type="button" className="dc-top" aria-expanded={isOpen} onClick={() => change(() => setOpen(isOpen ? null : c.id))}>
                  <span className="dc-row">
                    <span className="dc-stage">{c.stage ?? "Every day"}</span>
                    <span className={`dc-who${c.live ? " live" : c.who === "You" ? " you" : ""}`}>{c.live ? <i aria-hidden="true" /> : null}{c.who}{c.live ? <span className="sr-only"> is working on it now</span> : null}</span>
                  </span>
                  <span className="dc-title"><b className="dc-name">{c.name}</b><ChevronDown className="dc-arrow" aria-hidden="true" /></span>
                  {isOpen && c.group === "you" ? null : <span className="dc-line">{c.line}</span>}
                </button>
                {!isOpen && (c.go || c.more || c.buttons) ? (
                  <div className="dc-foot">
                    {!c.go ? c.buttons : c.go.outside ? <a className="btn dc-go" href={c.go.href!} target="_blank" rel="noreferrer">{c.go.label}</a>
                      : c.go.href ? <Link className="btn dc-go" href={c.go.href} scroll={false}>{c.go.label}</Link>
                      : <button type="button" className="btn dc-go" onClick={() => change(() => setOpen(c.id))}>{c.go.label}</button>}
                    {c.more ? <span className="dc-more">+{c.more} more</span> : null}
                  </div>
                ) : null}
                {isOpen ? <div className="dc-body">{c.body}{c.href ? <Link className="dc-page" href={c.href}>Open the whole business</Link> : null}</div> : null}
              </li>
            );
          })}
        </ul>
      ) : <p className="dc-none">{GROUPS.find((g) => g.key === shown)!.none}</p>}
    </div>
  );
}
