"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

/**
 * One closed row on the business page: an icon, a name and one line saying what's inside. A tap opens it smoothly. A
 * link to #id, or to an anchor of something inside it, opens it and goes there.
 */
export function Fold({ id, anchors = [], icon, title, summary, start = false, children }: {
  id: string; anchors?: string[]; icon: ReactNode; title: string; summary?: ReactNode; start?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(start);
  const [still, setStill] = useState(start); // fully open: nothing is clipped, so tips can hang over the edge
  const root = useRef<HTMLElement>(null);
  const body = useId();
  const mine = [id, ...anchors].join(" ");

  useEffect(() => {
    if (!open) { setStill(false); return; }
    const timer = setTimeout(() => setStill(true), 380);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = (hash: string) => {
      const to = decodeURIComponent(hash.replace(/^#/, ""));
      if (!to || !mine.split(" ").includes(to)) return;
      setOpen(true);
      clearTimeout(timer);
      timer = setTimeout(() => (document.getElementById(to) ?? root.current)?.scrollIntoView({ block: "start", behavior: "smooth" }), 400); // once it has opened, so there is room to scroll
    };
    const moved = () => go(window.location.hash);
    // The router changes the address without a hashchange, and a second tap on the same link changes nothing at all.
    const tapped = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href*='#']") as HTMLAnchorElement | null;
      if (a && a.pathname === window.location.pathname) go(a.hash);
    };
    moved();
    window.addEventListener("hashchange", moved);
    document.addEventListener("click", tapped);
    return () => { clearTimeout(timer); window.removeEventListener("hashchange", moved); document.removeEventListener("click", tapped); };
  }, [mine]);

  return (
    <section ref={root} id={id} className={`fold${open ? " open" : ""}${still ? " still" : ""}`}>
      <button type="button" className="fold-top" aria-expanded={open} aria-controls={body} onClick={() => setOpen((o) => !o)}>
        <span className="fold-icon" aria-hidden="true">{icon}</span>
        <span className="fold-words"><b>{title}</b>{summary ? <span className="fold-sum">{summary}</span> : null}</span>
        <ChevronDown className="fold-arrow" aria-hidden="true" />
      </button>
      <div className="fold-body" id={body} inert={!open}><div className="fold-clip"><div className="fold-in">{children}</div></div></div>
    </section>
  );
}
