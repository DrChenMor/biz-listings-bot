"use client";

import { CalendarDays, Layers, LayoutGrid, ListTodo } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import type { Entry } from "@/lib/schedule";
import { AddTaskFold } from "./add-task";
import { CalendarBoard, WeekAhead } from "./calendar-board";
import { type DealCard, DealCards } from "./deal-cards";
import { planFor, usePlanned } from "./later";
import { StageBoard, type StageRow } from "./stage-board";

const VIEWS = [
  { key: "all", label: "Everything", icon: LayoutGrid }, { key: "tasks", label: "Tasks", icon: ListTodo },
  { key: "stages", label: "Stages", icon: Layers }, { key: "calendar", label: "Calendar", icon: CalendarDays },
] as const;
type View = (typeof VIEWS)[number]["key"];
const uidOf = (r: { id: string; key: string }) => `${r.id}|${r.key}`;

/** The Dashboard's control room: the tasks with the days ahead always beside them, every business by stage, and the calendar. */
export function ControlRoom({ cards, entries: given, rows, today, beat }: { cards: DealCard[]; entries: Entry[]; rows: StageRow[]; today: string; beat: ReactNode }) {
  const [view, setView] = useState<View>("all");
  // A task moved to another day shows there at once; the desk's own answer follows a moment later.
  const [moved, setMoved] = useState<Map<string, string | null>>(new Map());

  function change(to: View) {
    const go = () => setView(to);
    const doc = document as Document & { startViewTransition?: (run: () => void) => unknown };
    if (!doc.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) go();
    else doc.startViewTransition(() => flushSync(go));
  }
  function pick(to: View) {
    localStorage.setItem("room-view", to);
    window.history.replaceState(null, "", to === "all" ? window.location.pathname : `#${to}`);
    change(to);
  }
  useEffect(() => {
    const known = (v: string | null) => (v === "timeline" ? "stages" : VIEWS.some((x) => x.key === v) ? (v as View) : null);
    const read = () => known(window.location.hash.slice(1));
    const first = read() ?? known(localStorage.getItem("room-view"));
    if (first) setView(first);
    const on = () => { const v = read(); if (v) setView(v); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  usePlanned((news) => setMoved((m) => new Map(m).set(uidOf(news.ref), "problem" in news ? news.was : news.day)));
  useEffect(() => {
    setMoved((m) => {
      const day = new Map(given.map((e) => [e.uid, e.day]));
      const left = new Map([...m].filter(([uid, d]) => day.has(uid) && day.get(uid) !== d));
      return left.size === m.size ? m : left;
    });
  }, [given]);

  const entries = useMemo(() => given.map((e) => (moved.has(e.uid) ? { ...e, day: moved.get(e.uid)! } : e)), [given, moved]);
  const businesses = useMemo(() => rows.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), [rows]);
  const tray = entries.filter((e) => !e.day);
  const shownCards = cards.filter((c) => c.more || !c.task || !((moved.get(uidOf(c.task)) ?? "") > today));

  function move(entry: Pick<Entry, "uid">, day: string | null) {
    const e = entries.find((x) => x.uid === entry.uid);
    if (!e?.key || !e.deal || e.day === day) return;
    void planFor({ id: e.deal.id, key: e.key, title: e.title }, day, e.day);
  }

  const all = view === "all";
  return (
    <div className={`cr cr-${view}`} id="control-room">
      <div className="cr-head">
      <div className="cr-tabs seg" role="group" aria-label="What to show">
        {VIEWS.map(({ key, label, icon: Icon }) => <button key={key} type="button" aria-pressed={view === key} onClick={() => pick(key)}><Icon aria-hidden="true" /><span>{label}</span></button>)}
      </div>
      <AddTaskFold businesses={businesses} />
      </div>
      <div className="cr-grid">
        {all || view === "tasks" ? (
          <section className="cr-tasks" id="todo" aria-label="Your businesses">
            <DealCards cards={shownCards} limit={all ? 6 : undefined} />
            {beat}
          </section>
        ) : null}
        {view === "stages" ? <section className="cr-box cr-stages" aria-label="Every business by stage"><StageBoard rows={rows} today={today} /></section> : null}
        {view !== "calendar" ? (
          <section className="cr-box cr-week" aria-label="The next seven days">
            <header><h2>Next 7 days</h2><button type="button" className="cr-open" onClick={() => pick("calendar")}>Calendar</button></header>
            <WeekAhead entries={entries} today={today} onDrop={move} onMove={move} />
          </section>
        ) : null}
        {view === "calendar" ? <section className="cr-box" aria-label="Calendar"><CalendarBoard entries={entries} tray={tray} today={today} onDrop={move} onMove={move} /></section> : null}
      </div>
    </div>
  );
}
