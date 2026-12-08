"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * A bar across the top, and a "Loading…" or "Saving…" pill, from the moment a link is clicked or a form is sent until
 * the next page arrives. Pages are made on the server, so without it a click looks like nothing happened.
 */
export function BusyBar({ stamp }: { stamp: number }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [busy, setBusy] = useState<null | "Loading…" | "Saving…">(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A new address, or a fresh page from the server (stamp changes on every server render, even to the same address),
  // means the click or the save is done.
  useEffect(() => {
    setBusy(null);
    if (timer.current) clearTimeout(timer.current);
  }, [pathname, params, stamp]);

  useEffect(() => {
    const start = (what: "Loading…" | "Saving…") => {
      setBusy(what);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setBusy(null), 20_000);  // Never spin for ever.
    };
    const onClick = (event: MouseEvent) => {
      // Next.js links mark the click as handled (they navigate themselves), so defaultPrevented says nothing here.
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const a = (event.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;  // Same page, or a #jump.
      start("Loading…");
    };
    const onSubmit = (event: SubmitEvent) => {
      // A cancelled confirm never gets here: ConfirmButton stops the click before the form is sent.
      const form = event.target as HTMLFormElement;
      start(form.getAttribute("method")?.toLowerCase() === "get" ? "Loading…" : "Saving…");
    };
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit);
    };
  }, []);

  if (!busy) return null;
  return (
    <>
      <div className="busybar" aria-hidden="true"><span /></div>
      <div className="busypill" role="status">{busy}</div>
    </>
  );
}
