"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, dayLabel, mergeCalendar } from "@/lib/agenda-rules";
import { type Entry, shortDay, step, type View, viewDays, viewTitle } from "@/lib/schedule";
import { tone } from "@/lib/stage-look";
import { DayChoices } from "./later";

type Google = { day: string; time?: string; title: string; link: string };
export type GoogleState = "loading" | "on" | "off" | "api_off" | "broken";

/** Tom's Google Calendar for the days on screen, kept once read so going back and forth is instant. */
export function useGoogle(from: string, days: number): { state: GoogleState; events: Google[] } {
  const [kept, setKept] = useState<Record<string, { state: GoogleState; events: Google[] }>>({});
  const key = `${from}|${days}`;
  useEffect(() => {
    if (kept[key]) return;
    let live = true;
    fetch(`/api/calendar?from=${from}&days=${days}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .catch(() => ({ state: "broken", events: [] }))
      .then((d) => { if (live) setKept((k) => ({ ...k, [key]: d })); });
    return () => { live = false; };
  }, [key, from, days, kept]);
  return kept[key] ?? { state: "loading", events: [] };
}

const SAYS: Partial<Record<GoogleState, string>> = {
  loading: "Reading your Google Calendar", broken: "Your Google Calendar couldn't be read just now. The desk's own dates are here.",
  api_off: "The Google Calendar API is off in the desk's Google project, so only the desk's dates show.",
};
export function GoogleNote({ state }: { state: GoogleState }) {
  if (state === "on") return null;
  return <p className="cal-note" role="status">{state === "off" ? <>Google Calendar isn&apos;t connected, so only the desk&apos;s dates show. <Link href="/sources">Connect it</Link></> : SAYS[state]}</p>;
}

/** The desk's entries and Google's, a meeting that's in both shown once, by day and in time order. */
export function useDays(entries: Entry[], google: Google[]): Map<string, Entry[]> {
  return useMemo(() => {
    const shown = entries.filter((e): e is Entry & { day: string } => Boolean(e.day));
    const items = [
      ...google.map((g, i) => ({ day: g.day, time: g.time, kind: "calendar" as const, title: g.title, href: undefined as string | undefined, deal: undefined as string | undefined, dealHref: undefined as string | undefined,
        entry: { uid: `g:${g.day}:${i}`, day: g.day, time: g.time, kind: "google", title: g.title, deal: null, href: g.link, external: true } as Entry })),
      ...shown.map((e) => ({ day: e.day, time: e.time, kind: (e.kind === "meeting" ? "meeting" : "task") as "meeting" | "task", title: e.title, href: e.deal?.href, deal: e.deal?.name, dealHref: undefined, entry: e })),
    ];
    const order = { google: 0, meeting: 0, prep: 1, task: 2, next: 2, back: 3 };
    const out = new Map<string, Entry[]>();
    for (const it of mergeCalendar(items) as typeof items) {
      // A Google event that is a desk meeting carries the business, so a tap opens it.
      const deal = it.kind === "calendar" && it.dealHref ? shown.find((e) => e.deal?.href === it.dealHref)?.deal ?? null : it.entry.deal;
      out.set(it.day, [...(out.get(it.day) ?? []), { ...it.entry, deal }]);
    }
    for (const list of out.values()) list.sort((a, b) => (a.time ?? "99").localeCompare(b.time ?? "99") || order[a.kind] - order[b.kind]);
    return out;
  }, [entries, google]);
}

export const DRAG = "application/x-desk-task";
export type Drop = (entry: Pick<Entry, "uid">, day: string) => void;

/** What a day needs to take a dropped task. */
export function dropOn(day: string, today: string, onDrop: Drop, mark: (day: string | null) => void) {
  if (day < today) return {};
  return {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; mark(day); } },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) mark(null); },
    onDrop: (e: React.DragEvent) => { const uid = e.dataTransfer.getData(DRAG); mark(null); if (uid) { e.preventDefault(); onDrop({ uid }, day); } },
  };
}

export function Chip({ entry, onPick }: { entry: Entry; onPick: (e: Entry) => void }) {
  return (
    <button type="button" className={`cal-chip k-${entry.kind === "google" && entry.deal ? "meeting" : entry.kind}`} style={{ "--tone": entry.deal ? tone(entry.deal.stage) : "#8a84a3" } as React.CSSProperties} draggable={Boolean(entry.key)}
      onDragStart={(e) => { e.dataTransfer.setData(DRAG, entry.uid); e.dataTransfer.effectAllowed = "move"; }}
      onClick={(e) => { e.stopPropagation(); onPick(entry); }} title={entry.deal && entry.kind !== "meeting" && entry.kind !== "prep" ? `${entry.deal.name}: ${entry.title}` : entry.title}>
      {entry.time ? <time>{entry.time}</time> : null}
      {entry.deal && entry.kind !== "google" && entry.kind !== "meeting" && entry.kind !== "prep" ? <b>{entry.deal.name}</b> : null}<span>{entry.title}</span>
    </button>
  );
}

/** What a tap on anything in the calendar opens: what it is, the business, and another day. */
export function EntrySheet({ entry, onClose, onMove }: { entry: Entry; onClose: () => void; onMove: (e: Entry, day: string | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="cal-sheet" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div>
        <header><span>{entry.day ? `${entry.time ? `${entry.time}, ` : ""}${shortDay(entry.day)}` : "No day yet"}</span>
          <button type="button" className="cal-x" aria-label="Close" onClick={() => ref.current?.close()}><X aria-hidden="true" /></button></header>
        <h3>{entry.title}</h3>
        {entry.deal ? <p>{entry.deal.name}{entry.deal.stage ? `, ${entry.deal.stage}` : ""}</p> : null}
        {entry.key ? <div className="cal-move"><small>{entry.day ? "Move it to" : "Plan it for"}</small>
          <DayChoices was={entry.day} onPick={(day) => { onMove(entry, day); ref.current?.close(); }} /></div>
          : entry.kind === "meeting" ? <p className="cal-why">To move a meeting, agree on the new time with them first. Then change it on the business page.</p> : null}
        <footer>
          {entry.deal ? <Link className="btn primary" href={entry.href && !entry.external ? entry.href : entry.deal.href}>Open the business</Link> : null}
          {entry.external && entry.href ? <a className="btn" href={entry.href} target="_blank" rel="noreferrer">Open in Google</a> : null}
          {entry.key && entry.key !== "next" && entry.day ? <button type="button" className="btn" onClick={() => { onMove(entry, null); ref.current?.close(); }}>Do it now</button> : null}
        </footer>
      </div>
    </dialog>
  );
}

const VIEWS: { key: View; label: string }[] = [{ key: "week", label: "Week" }, { key: "two", label: "2 weeks" }, { key: "month", label: "Month" }, { key: "list", label: "List" }];
const NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FITS: Record<View, number> = { week: 12, two: 5, month: 3, list: 99 };

/** The full calendar: any date, four views, and a tray of tasks with no day to drag onto one. */
export function CalendarBoard({ entries, tray, today, onDrop, onMove }: { entries: Entry[]; tray: Entry[]; today: string; onDrop: Drop; onMove: (e: Entry, day: string | null) => void }) {
  const [view, setView] = useState<View>("week");
  const [at, setAt] = useState(today);
  const [picked, setPicked] = useState<Entry | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [full, setFull] = useState<string | null>(null);
  const [day, setDay] = useState(today); // on a phone the month shows one day's list under it
  useEffect(() => { const v = localStorage.getItem("cal-view"); if (VIEWS.some((x) => x.key === v)) setView(v as View); }, []);

  const days = viewDays(view, at);
  const google = useGoogle(days[0], days.length);
  const byDay = useDays(entries, google.events);
  const listed = view === "list" ? days.filter((d) => byDay.get(d)?.length || d === today) : days;
  const go = (to: string) => { setAt(to); setFull(null); setDay(viewDays(view, to).includes(today) ? today : view === "month" ? `${to.slice(0, 7)}-01` : to); };

  return (
    <div className={`cal v-${view}`}>
      <div className="cal-bar">
        <div className="cal-nav">
          <button type="button" aria-label="Earlier" onClick={() => go(step(view, at, -1))}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" className="cal-today" onClick={() => go(today)}>Today</button>
          <button type="button" aria-label="Later" onClick={() => go(step(view, at, 1))}><ChevronRight aria-hidden="true" /></button>
          <h2 aria-live="polite">{viewTitle(view, at)}</h2>
        </div>
        <div className="seg" role="group" aria-label="Calendar view">
          {VIEWS.map((v) => <button key={v.key} type="button" aria-pressed={view === v.key} onClick={() => { setView(v.key); setFull(null); localStorage.setItem("cal-view", v.key); }}>{v.label}</button>)}
        </div>
      </div>
      <GoogleNote state={google.state} />
      <div className="cal-body">
        {tray.length ? (
          <aside className="cal-tray" aria-label="Tasks with no day yet">
            <h3>No day yet <span>{tray.length}</span></h3>
            <p><span className="cal-drag">Drag one to a day, or click it.</span><span className="cal-tap">Tap one to pick its day.</span></p>
            <div>{tray.map((e) => <Chip key={e.uid} entry={e} onPick={setPicked} />)}</div>
          </aside>
        ) : null}
        <div className="cal-main">
          {view === "list" ? null : <div className="cal-names" aria-hidden="true">{NAMES.map((n) => <span key={n}>{n}</span>)}</div>}
          <div className="cal-grid">
            {listed.map((d) => {
              const items = byDay.get(d) ?? [];
              const fits = full === d ? 99 : FITS[view];
              const cls = ["cal-day", d === today ? "today" : "", d < today ? "past" : "", view === "month" && d.slice(0, 7) !== at.slice(0, 7) ? "out" : "", over === d ? "over" : "", day === d ? "sel" : "", items.length ? "" : "empty"].join(" ");
              return (
                <section key={d} className={cls} aria-label={dayLabel(d, today)} onClick={() => setDay(d)} {...dropOn(d, today, onDrop, setOver)}>
                  <h3><span className="cal-long">{dayLabel(d, today)}</span><span className="cal-num">{Number(d.slice(8))}{d.endsWith("-01") ? ` ${shortDay(d).split(" ")[1]}` : ""}</span></h3>
                  {items.slice(0, fits).map((e) => <Chip key={e.uid} entry={e} onPick={setPicked} />)}
                  {items.length > fits ? <button type="button" className="cal-more" onClick={(e) => { e.stopPropagation(); setFull(d); }}>+{items.length - fits} more</button> : null}
                  {items.length ? <span className="cal-dots" aria-hidden="true">{items.slice(0, 4).map((e) => <i key={e.uid} style={{ "--tone": e.deal ? tone(e.deal.stage) : "#8a84a3" } as React.CSSProperties} />)}</span> : null}
                </section>
              );
            })}
          </div>
          {view === "month" ? (
            <div className="cal-one"><h3>{dayLabel(day, today)}</h3>
              {(byDay.get(day) ?? []).length ? byDay.get(day)!.map((e) => <Chip key={e.uid} entry={e} onPick={setPicked} />) : <p>Nothing planned</p>}</div>
          ) : null}
        </div>
      </div>
      {picked ? <EntrySheet key={picked.uid} entry={picked} onClose={() => setPicked(null)} onMove={onMove} /> : null}
    </div>
  );
}

/** The next seven days, small, for the control room's side. Each day takes a dropped task. */
export function WeekAhead({ entries, today, onDrop, onMove }: { entries: Entry[]; today: string; onDrop: Drop; onMove: (e: Entry, day: string | null) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const google = useGoogle(today, 7);
  const byDay = useDays(entries, google.events);
  const [picked, setPicked] = useState<Entry | null>(null);
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="wk">
      {days.map((d) => {
        const items = byDay.get(d) ?? [];
        return (
          <section key={d} className={`wk-day${d === today ? " today" : ""}${over === d ? " over" : ""}${items.length ? "" : " empty"}`} {...dropOn(d, today, onDrop, setOver)}>
            <h3>{dayLabel(d, today)}</h3>
            {items.length ? <div>{items.map((e) => <Chip key={e.uid} entry={e} onPick={setPicked} />)}</div> : <span>{over === d ? "Drop it here" : "Free"}</span>}
          </section>
        );
      })}
      <GoogleNote state={google.state} />
      {picked ? <EntrySheet key={picked.uid} entry={picked} onClose={() => setPicked(null)} onMove={onMove} /> : null}
    </div>
  );
}
