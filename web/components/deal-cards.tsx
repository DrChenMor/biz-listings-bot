"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import type { CardFace, Group } from "@/lib/deal-cards";
import type { PlanRef } from "@/lib/schedule";
import { tone } from "@/lib/stage-look";
import { DRAG } from "./calendar-board";

export type DealCard = CardFace & {
  id: string; name: string; stage: string | null; href: string | null; more: number;
  /** The first task's button on the closed card: a link, or with no address, one that opens the card. */
  go: { label: string; href: string | null; outside: boolean } | null;
  /** The answers to the question, when that's what the card asks. */
  buttons: ReactNode;
  body: ReactNode;
  /** The first thing it asks, so the card can be dragged onto a day. */
  task: PlanRef | null;
};

const GROUPS: { key: Group; label: string; about: string; none: string }[] = [
  { key: "you", label: "Needs you", about: "Your turn. Open one to do it, say what happened, or put it off to another day.", none: "Nothing needs you right now." },
  { key: "agents", label: "Agents on it", about: "An agent is doing the next step. Nothing for you here.", none: "No agent has a job right now." },
  { key: "waiting", label: "Waiting", about: "Not your turn. Each one comes back to Needs you when they answer, or on its day.", none: "Nobody's keeping you waiting." },
];

const PARTS = [{ key: "them", label: "Waiting for the other side" }, { key: "later", label: "You put these off" }, { key: "none", label: "Nothing planned" }] as const;

/**
 * The Dashboard: one small closed card a business. Its stage, its name, one line, and who has it. A tap opens it in
 * place, across the row, with the status and the buttons; everything else stays small.
 */
export function DealCards({ cards, limit }: { cards: DealCard[]; limit?: number }) {
  const count = (g: Group) => cards.filter((c) => c.group === g).length;
  const [picked, setPicked] = useState<Group | null>(null);
  const shown = picked ?? GROUPS.find((g) => count(g.key))?.key ?? "you";
  const [open, setOpen] = useState<string | null>(null);
  const [every, setEvery] = useState(false);

  // The browser morphs the cards from where they were to where they go. Without that, or with motion turned off, it just opens.
  function change(go: () => void) {
    const doc = document as Document & { startViewTransition?: (run: () => void) => unknown };
    if (!doc.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) go();
    else doc.startViewTransition(() => flushSync(go));
  }

  const order = (c: DealCard) => PARTS.findIndex((p) => p.key === (c.part ?? "them"));
  const mine = shown === "waiting" ? cards.filter((c) => c.group === shown).sort((a, b) => order(a) - order(b)) : cards.filter((c) => c.group === shown);
  const listed = limit && !every ? mine.slice(0, limit) : mine;
  return (
    <div className="dcs">
      <div className="dc-tabs" role="tablist" aria-label="Businesses">
        {GROUPS.map((g) => (
          <button key={g.key} type="button" role="tab" aria-selected={shown === g.key} className={shown === g.key ? "on" : ""} onClick={() => change(() => { setPicked(g.key); setOpen(null); setEvery(false); })}>
            {g.label}<span>{count(g.key)}</span>
          </button>
        ))}
      </div>
      {mine.length ? <p className="dc-about">{GROUPS.find((g) => g.key === shown)!.about}</p> : null}
      {mine.length ? (
        <ul className="dc-grid">
          {listed.map((c, i) => {
            const isOpen = open === c.id;
            const part = shown === "waiting" && (i === 0 || order(listed[i - 1]) !== order(c)) ? PARTS[order(c)] : null;
            return (
              <Fragment key={c.id}>
              {part ? <li className="dc-part" role="presentation"><h3>{part.label}<span>{mine.filter((x) => order(x) === order(c)).length}</span></h3></li> : null}
              <li className={`dc${isOpen ? " open" : ""}`} style={{ "--tone": tone(c.stage), viewTransitionName: `dc-${shown}-${i}` } as React.CSSProperties}
                draggable={Boolean(c.task && !isOpen)} onDragStart={(e) => { if (!c.task) return; e.dataTransfer.setData(DRAG, `${c.task.id}|${c.task.key}`); e.dataTransfer.effectAllowed = "move"; }}>
                <button type="button" className="dc-top" aria-expanded={isOpen} onClick={() => change(() => setOpen(isOpen ? null : c.id))}>
                  <span className="dc-row">
                    <span className="dc-stage">{c.stage ?? "Every day"}</span>
                    <span className={`dc-who${c.live ? " live" : c.who === "You" ? " you" : ""}`}>{c.live ? <i aria-hidden="true" /> : null}{c.who}{c.live ? <span className="sr-only"> is working on it now</span> : null}</span>
                  </span>
                  <span className="dc-title"><b className="dc-name">{c.name}</b><ChevronDown className="dc-arrow" aria-hidden="true" /></span>
                  {isOpen && (c.group === "you" || c.part === "later") ? null : <span className="dc-line">{c.line}</span>}
                </button>
                {!isOpen && (c.go || c.more || c.buttons) ? (
                  <div className="dc-foot">
                    {!c.go ? c.buttons : c.go.outside ? <a className="btn primary dc-go" href={c.go.href!} target="_blank" rel="noreferrer">{c.go.label}</a>
                      : c.go.href ? <Link className="btn primary dc-go" href={c.go.href} scroll={false}>{c.go.label}</Link>
                      : <button type="button" className="btn primary dc-go" onClick={() => change(() => setOpen(c.id))}>{c.go.label}</button>}
                    {c.more ? <span className="dc-more">+{c.more} more</span> : null}
                  </div>
                ) : null}
                {isOpen ? <div className="dc-body">{c.body}{c.href ? <Link className="dc-page" href={c.href}>Open the whole business</Link> : null}</div> : null}
              </li>
              </Fragment>
            );
          })}
        </ul>
      ) : <p className="dc-none">{GROUPS.find((g) => g.key === shown)!.none}</p>}
      {mine.length > listed.length ? <button type="button" className="btn dc-all" onClick={() => change(() => setEvery(true))}>Show all {mine.length}</button> : null}
    </div>
  );
}
