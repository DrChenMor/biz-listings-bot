"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Feedback } from "@/components/feedback";
import { agentOf } from "@/lib/agent-of";
import { type ReactNode, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { todoClose, todoReopen, todoSeen, type TodoRef } from "@/lib/todo-actions";
import { GROUPS, type Group, type TodoMeta } from "@/lib/todo-meta";
import { tone } from "@/lib/stage-look";
import { Info } from "./info";
import { asksOutcome } from "@/lib/happened";
import { Happened } from "./happened";
import { Later, perthToday, usePlanned } from "./later";

export type TodoItem = {
  uid: string; ref: TodoRef; meta: TodoMeta; ago: string;
  /** The day it was planned for, once that day has come. */
  due?: string;
  deal: { id?: string; name: string; href: string; stage?: string | null; where?: string | null } | null;
  /** The task's own buttons and links (the agent's email, the form signer, Gmail), rendered on the server. */
  detail: ReactNode;
  /** Open when the page loads: the daily review when there's something in it, or the first decision. */
  startOpen?: boolean;
};

type Toast = { item: TodoItem; decision: "done" | "skipped"; passedFrom?: string | null } | null;

// One tap says why a task wasn't needed; the agents read these and stop making the same kind of task.
const WHY = ["Already done", "Not relevant any more", "About a different business", "The agent got it wrong"];
const PASSING = "I'm passing on the business";

// The badge for tasks answered inside the card: repeat arrows for every day, a spark for decisions, an envelope for emails.
const BADGE: Record<string, string> = {
  daily: "M17 2l3 3-3 3 M4 11V9a4 4 0 014-4h12 M7 22l-3-3 3-3 M20 13v2a4 4 0 01-4 4H4",
  decide: "M12 3v4 M12 17v4 M3 12h4 M17 12h4 M6 6l2.5 2.5 M15.5 15.5L18 18 M6 18l2.5-2.5 M15.5 8.5L18 6",
  call: "M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a1 1 0 01-1 1A15 15 0 014 5a1 1 0 011-1z",
  email: "M4 6h16v12H4z M4 7l8 6 8-6",
};

// The folded line's breakdown, in plain words.
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const SAY: Record<Group, (n: number) => string> = {
  daily: () => "the daily review", decide: (n) => plural(n, "decision", "decisions"), email: (n) => plural(n, "email to approve", "emails to approve"),
  sign: (n) => `${n} to sign`, read: (n) => `${n} to read`, reply: (n) => plural(n, "reply or follow-up", "replies and follow-ups"), other: (n) => plural(n, "other task", "other tasks"),
};

const CHECK_MS = 420;
const LEAVE_MS = 380;

/**
 * The To do list: one card per task, closed to a single line, opened with a tap. The tick ticks, the card slides away,
 * and Undo brings it back. Every open, link, tick, Not needed and Undo goes to the learning log.
 */
export function TodoBoard({ items, doneToday = 0, empty, showFilters = true, foldable = false, refreshAfter = false }: {
  items: TodoItem[]; doneToday?: number; empty: string; showFilters?: boolean;
  /** The dashboard's list: one line until Tom opens it, and it stays the way he left it (Tom, 17 Dec). */
  foldable?: boolean;
  /** Inside a small card: once Undo has gone, the page is read again, so the card moves on to what's next. */
  refreshAfter?: boolean;
}) {
  const [unfolded, setUnfolded] = useState(!foldable);
  useEffect(() => {
    if (foldable && (localStorage.getItem("todo-open") === "1" || window.location.hash === "#todo")) setUnfolded(true);
  }, [foldable]);
  function fold() {
    setUnfolded((u) => { localStorage.setItem("todo-open", u ? "0" : "1"); return !u; });
  }
  const [filter, setFilter] = useState<Group | "all">("all");
  const [open, setOpen] = useState<Set<string>>(() => new Set((items.some((i) => i.startOpen) ? items.filter((i) => i.startOpen) : items.filter((i) => i.meta.check === "none" && i.meta.group !== "daily").slice(0, 1)).map((i) => i.uid)));
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<Toast>(null);
  const [doneHere, setDoneHere] = useState(0);
  const [, startTransition] = useTransition();
  const seen = useRef(new Set<string>());
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const live = items.filter((i) => !gone.has(i.uid));
  const counts = useMemo(() => {
    const c = new Map<Group, number>();
    for (const i of live) c.set(i.meta.group, (c.get(i.meta.group) ?? 0) + 1);
    return c;
  }, [live]);
  const shown = live.filter((i) => filter === "all" || i.meta.group === filter);
  // One card a business, its tasks inside, in the order its first task comes (Tom, 17 Dec). The every-day review and
  // tasks with no business stand alone.
  const groups = (() => {
    const out: { key: string; deal: TodoItem["deal"]; items: TodoItem[] }[] = [];
    const at = new Map<string, number>();
    for (const item of shown) {
      const key = item.deal ? `d:${item.deal.id ?? item.deal.href}` : `t:${item.uid}`;
      if (at.has(key)) out[at.get(key)!].items.push(item);
      else { at.set(key, out.length); out.push({ key, deal: item.deal, items: [item] }); }
    }
    return out;
  })();
  useEffect(() => { if (filter !== "all" && !counts.get(filter)) setFilter("all"); }, [counts, filter]);

  const add = (set: Set<string>, uid: string) => new Set(set).add(uid);
  const drop = (set: Set<string>, uid: string) => { const next = new Set(set); next.delete(uid); return next; };

  function toggle(item: TodoItem) {
    setOpen((o) => (o.has(item.uid) ? drop(o, item.uid) : add(o, item.uid)));
    if (!open.has(item.uid) && !seen.current.has(item.uid)) {
      seen.current.add(item.uid);
      void todoSeen(item.ref, "opened").catch(() => null);
    }
  }

  const router = useRouter();
  const [asking, setAsking] = useState<string | null>(null);
  const [why, setWhy] = useState("");

  function close(item: TodoItem, decision: "done" | "skipped", reason: string | null = null) {
    setAsking(null);
    setWhy("");
    if (decision === "done") setChecked((c) => add(c, item.uid));
    setTimeout(() => setLeaving((l) => add(l, item.uid)), decision === "done" ? CHECK_MS : 0);
    setTimeout(() => setGone((g) => add(g, item.uid)), (decision === "done" ? CHECK_MS : 0) + LEAVE_MS);
    if (decision === "done") setDoneHere((n) => n + 1);
    startTransition(() => {
      // An email that goes with it (Pass and email the broker) opens in the send window, ready to send.
      void todoClose(item.ref, decision, item.meta.check === "next" && decision === "done", reason)
        .then((r) => {
          if (r?.passedFrom) { // his reason was that he's passing: say so, with time to undo it
            if (toastTimer.current) clearTimeout(toastTimer.current);
            setToast({ item, decision, passedFrom: r.passedFrom });
            toastTimer.current = setTimeout(() => { setToast(null); if (refreshAfter) router.refresh(); }, 15_000);
          }
          if (r?.compose) router.replace(`${window.location.pathname}?compose=${r.compose}${window.location.hash}`, { scroll: false });
        });
    });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ item, decision });
    toastTimer.current = setTimeout(() => { setToast(null); if (refreshAfter) router.refresh(); }, 6000);
  }

  /** Planned for a later day: it slides away like Done. If the day didn't save, or it's undone, it comes back. */
  function plan(item: TodoItem) {
    setLeaving((l) => add(l, item.uid));
    setTimeout(() => setGone((g) => add(g, item.uid)), LEAVE_MS);
  }
  usePlanned((news) => {
    const uid = `${news.ref.id}|${news.ref.key}`;
    if ("problem" in news || news.day === null || news.day <= perthToday()) for (const set of [setLeaving, setGone]) set((s) => drop(s, uid));
  });

  function undo() {
    if (!toast) return;
    const { item, decision, passedFrom } = toast;
    setToast(null);
    for (const set of [setChecked, setLeaving, setGone]) set((s) => drop(s, item.uid));
    if (decision === "done") setDoneHere((n) => Math.max(0, n - 1));
    startTransition(async () => {
      await todoReopen(item.ref, passedFrom ?? null);
      if (passedFrom) router.replace(`${window.location.pathname}${window.location.hash}`, { scroll: false }); // closes the goodbye email
    });
  }

  function logLink(item: TodoItem, e: React.MouseEvent) {
    const a = (e.target as HTMLElement).closest("a");
    if (a?.href && /^https?:/.test(a.href) && !a.href.startsWith(window.location.origin)) void todoSeen(item.ref, "link", a.href).catch(() => null);
  }

  const done = doneToday + doneHere;
  const businesses = new Set(live.map((i) => i.deal?.id ?? i.deal?.href).filter(Boolean)).size;
  const breakdown = GROUPS.filter((g) => counts.get(g.group)).map((g) => SAY[g.group](counts.get(g.group)!)).join(" · ");
  const total = live.length + done;
  const share = total ? done / total : 1;

  const renderItem = (item: TodoItem, i: number, inGroup: boolean) => {
            const m = item.meta;
            const isOpen = open.has(item.uid);
            // A call has more than one ending, so it's never only ticked: he says how it went (31 Dec).
            const calling = m.check === "done" && Boolean(item.ref.id) && asksOutcome(m.title);
            const cls = ["tb-item", `t-${m.tone}`, isOpen ? "open" : "", checked.has(item.uid) ? "checked" : "", leaving.has(item.uid) ? "leaving" : ""].join(" ");
            return (
              <li key={item.uid} className={cls} style={{ "--i": Math.min(i, 12) } as React.CSSProperties}>
                <div className="tb-card">
                  <div className="tb-row" onClick={() => toggle(item)}>
                    {m.check === "none" || calling ? (
                      <span className={`tb-badge${m.group === "daily" ? " daily" : ""}`} aria-hidden="true">
                        <svg viewBox="0 0 24 24"><path d={calling ? BADGE.call : BADGE[m.group] ?? BADGE.email} /></svg>
                      </span>
                    ) : (
                      <button type="button" className="tb-check" aria-label={m.agentKind === "not_available" ? "Pass and email the broker" : m.agentKind === "read_send" ? "Yes, send it" : m.check === "next" ? "I've done it" : "Done"}
                        title={m.agentKind === "read_send" ? "Yes, send it: the Sender sends these exact words" : m.check === "next" ? "I've done it: the agent takes the next step" : "Done"}
                        onClick={(e) => { e.stopPropagation(); close(item, "done"); }}>
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.5l4 4 8-9" /></svg>
                      </button>
                    )}
                    <div className="tb-main">
                      <span className="tb-title">{m.title}</span>
                      <span className="tb-meta">
                        <span className="tb-tag">{m.tag}</span>
                        {m.verdict ? <span className={`tb-tag t-${m.verdict.tone}`}>{m.verdict.text}</span> : null}
                        {item.deal && !inGroup ? <Link className="tb-deal" href={item.deal.href} onClick={(e) => e.stopPropagation()}>{item.deal.name}</Link> : null}
                        {item.ago ? <span className="tb-ago">{item.ago}</span> : null}
                      </span>
                      {m.sub ? <span className="tb-sub">{m.sub}</span> : null}
                    </div>
                    {m.quick ? (
                      m.quick.expand ? isOpen ? null : (
                        <button type="button" className="tb-quick" onClick={(e) => { e.stopPropagation(); if (!open.has(item.uid)) toggle(item); }}>{m.quick.label}</button>
                      ) : m.quick.outside ? (
                        <a className="tb-quick" href={m.quick.href} target="_blank" rel="noreferrer"
                          onClick={(e) => { e.stopPropagation(); void todoSeen(item.ref, "link", m.quick!.href).catch(() => null); }}>{m.quick.label}</a>
                      ) : (
                        <Link className="tb-quick" href={m.quick.href} onClick={(e) => { e.stopPropagation(); void todoSeen(item.ref, "link", m.quick!.href).catch(() => null); }}>{m.quick.label}</Link>
                      )
                    ) : m.check === "none" ? <span className="tb-quick ghost">Review</span> : null}
                    <svg className="tb-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                  </div>
                  <div className="tb-more" aria-hidden={!isOpen}>
                    <div>
                      <div className="tb-body" onClickCapture={(e) => logLink(item, e)}>
                        {item.detail}
                        {m.message ? (
                          <label className="pastebox">
                            <span className="lsub">{m.agentKind === "read_send" ? "The exact words the Sender will send" : "The message: copy it into the form"} ({m.message.length} characters)</span>
                            <textarea className="input" readOnly rows={7} defaultValue={m.message} />
                          </label>
                        ) : null}
                        {item.deal ? (
                          <Link className="tb-open-deal" href={item.deal.href}>
                            Open {item.deal.name} in the pipeline <span aria-hidden="true">→</span>
                          </Link>
                        ) : null}
                        {item.deal?.id && m.agentKind ? (
                          <Feedback business={item.deal.id} agent={agentOf(m.agentKind)} item={`The task: ${m.title}`}
                            about="this task" hint="What's off? e.g. wrong number" />
                        ) : null}
                        {m.check === "none" ? (item.ref.id && item.deal?.stage !== "Passed" ? <div className="tb-foot"><Later task={{ id: item.ref.id, key: item.ref.key, title: m.title }} was={item.due ?? null} onPlanned={() => plan(item)} /></div> : null) : (
                          asking === item.uid ? (
                            <div className="tb-why">
                              <span className="tb-why-q">Why isn&apos;t it needed? It helps the agent learn.</span>
                              <div className="tb-why-chips">
                                {WHY.map((w) => <button key={w} type="button" className="tb-chip" onClick={() => close(item, "skipped", w)}>{w}</button>)}
                                {m.group !== "daily" && item.deal?.stage !== "Passed" ? <button type="button" className="tb-chip passchip" onClick={() => close(item, "skipped", PASSING)}>{PASSING}</button> : null}
                              </div>
                              <form className="tb-why-own" onSubmit={(e) => { e.preventDefault(); close(item, "skipped", why || null); }}>
                                <input className="input" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} autoFocus
                                  placeholder="Or in your words, e.g. I already met them" aria-label="Why it isn't needed" />
                                <button type="submit" className="tb-skip">{why ? "Remove it" : "Remove without a reason"}</button>
                                <button type="button" className="tb-why-cancel" onClick={() => { setAsking(null); setWhy(""); }}>Keep it</button>
                              </form>
                            </div>
                          ) : (
                            <>
                            {calling ? <Happened id={item.ref.id} task={{ key: item.ref.key, title: m.title }} start onSaved={(leaves) => { if (leaves) plan(item); }} /> : null}
                            <div className="tb-foot">
                              {calling ? null : <button type="button" className="tb-done" onClick={() => close(item, "done")}>
                                {m.agentKind === "not_available" ? "Pass and email the broker" : m.check === "next" ? "I've done it" : "Done"}
                              </button>}
                              <button type="button" className="tb-skip" onClick={() => { setAsking(item.uid); setWhy(""); }}>Not needed</button>
                              {item.ref.id && item.deal?.stage !== "Passed" ? <Later task={{ id: item.ref.id, key: item.ref.key, title: m.title }} was={item.due ?? null} onPlanned={() => plan(item)} /> : null}
                            </div>
                            </>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </li>
            );
  };

  return (
    <div className={`tb${unfolded ? " open" : ""}`}>
      {foldable ? (
        <button type="button" className="tb-fold" onClick={fold} aria-expanded={unfolded} aria-controls="todo-list">
      <div className="tb-head">
        <div className="tb-ring" aria-label={`${done} done today`} title={`${done} done today`}>
          <svg viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="18" className="tb-ring-bg" />
            <circle cx="22" cy="22" r="18" className="tb-ring-fg" style={{ strokeDashoffset: 113.1 * (1 - share) }} />
          </svg>
          <span>{live.length}</span>
        </div>
        <div className="tb-headtext">
          <span className="tb-count">{live.length ? `To do: ${live.length} ${live.length === 1 ? "task" : "tasks"}${businesses > 1 ? ` on ${businesses} businesses` : ""}` : "All clear"}</span>
          {foldable ? (
            <span className="tb-breakdown">{live.length ? breakdown : ""}{done ? `${live.length ? ". " : ""}${done} done today` : ""}</span>
          ) : <span className="lsub">{done ? `${done} done today. ` : ""}The agent asks before every email it sends, and learns from each answer.</span>}
        </div>
      </div>
          <span className="tb-fold-btn">{unfolded ? "Close" : "Open"}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></span>
        </button>
      ) : (
      <div className="tb-head">
        <div className="tb-ring" aria-label={`${done} done today`} title={`${done} done today`}>
          <svg viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="18" className="tb-ring-bg" />
            <circle cx="22" cy="22" r="18" className="tb-ring-fg" style={{ strokeDashoffset: 113.1 * (1 - share) }} />
          </svg>
          <span>{live.length}</span>
        </div>
        <div className="tb-headtext">
          <span className="tb-count">{live.length ? `To do: ${live.length} ${live.length === 1 ? "task" : "tasks"}${businesses > 1 ? ` on ${businesses} businesses` : ""}` : "All clear"}</span>
          {foldable ? (
            <span className="tb-breakdown">{live.length ? breakdown : ""}{done ? `${live.length ? ". " : ""}${done} done today` : ""}</span>
          ) : <span className="lsub">{done ? `${done} done today. ` : ""}The agent asks before every email it sends, and learns from each answer.</span>}
        </div>
      </div>
      )}

      {unfolded ? <div id="todo-list">
      {showFilters && live.length > 3 ? (
        <div className="tb-filters" role="tablist" aria-label="Show">
          <button type="button" role="tab" aria-selected={filter === "all"} className={`tb-pill${filter === "all" ? " on" : ""}`} onClick={() => setFilter("all")}>
            All<span className="n">{live.length}</span>
          </button>
          {GROUPS.filter((g) => counts.get(g.group)).map((g) => (
            <button key={g.group} type="button" role="tab" aria-selected={filter === g.group} className={`tb-pill${filter === g.group ? " on" : ""}`} onClick={() => setFilter(g.group)}>
              {g.label}<span className="n">{counts.get(g.group)}</span>
            </button>
          ))}
        </div>
      ) : null}

      {shown.length ? (
        <ul className="tb-list">
          {groups.map((g, gi) => g.deal ? (
            <li key={g.key} className="tb-group" style={{ "--i": Math.min(gi, 12), "--tone": tone(g.deal.stage) } as React.CSSProperties}>
              <div className="tb-ghead">
                <Link className="tb-gname" href={g.deal.href}>{g.deal.name}</Link>
                {g.deal.stage ? <span className="tb-gstage">{g.deal.stage}</span> : null}
                <span className="tb-gcount">{g.items.length === 1 ? "1 task" : `${g.items.length} tasks`}</span>
                {g.deal.where ? <Info text={g.deal.where} label={`Where ${g.deal.name} stands`} /> : null}
              </div>
              <ul className="tb-list">{g.items.map((item, i) => renderItem(item, i, true))}</ul>
            </li>
          ) : renderItem(g.items[0], gi, false))}
        </ul>
      ) : (
        <div className="tb-empty">
          <svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23" /><path d="M15 27l7 7 15-16" /></svg>
          <span className="tb-count">{live.length ? "Nothing here" : "All clear"}</span>
          <span className="lsub">{live.length ? "Pick another filter." : empty}</span>
          {live.length ? null : <span className="tb-confetti" aria-hidden="true">{Array.from({ length: 10 }, (_, k) => <i key={k} style={{ "--k": k } as React.CSSProperties} />)}</span>}
        </div>
      )}

      </div> : null}

      {toast ? (
        <div className="tb-toast" role="status" key={toast.item.uid}>
          <span>{toast.decision === "done" ? (toast.item.meta.agentKind === "not_available" ? "Passed. The email to the broker is open to send." : toast.item.meta.check === "next" ? "Done. The agent takes the next step." : "Done") : toast.passedFrom ? "Passed on the business" : "Removed"}</span>
          <button type="button" onClick={undo}>Undo</button>
        </div>
      ) : null}
    </div>
  );
}
