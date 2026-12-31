"use client";

import { CalendarClock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { planOn } from "@/lib/plan-actions";
import { laterChoices, type PlanRef, shortDay } from "@/lib/schedule";

type News = { ref: PlanRef; day: string | null; was: string | null } | { ref: PlanRef; problem: string; was: string | null };
const EVENT = "desk:planned";
export const perthToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });

/** Plans a task for a day, or takes the day away, and says so at the bottom of the page with an Undo. */
export async function planFor(ref: PlanRef, day: string | null, was: string | null = null): Promise<boolean> {
  const tell = (detail: News) => window.dispatchEvent(new CustomEvent<News>(EVENT, { detail }));
  tell({ ref, day, was });
  const r = await planOn(ref, day).catch(() => ({ problem: "It didn't save. Check your connection and try again." }));
  if (r.problem) tell({ ref, problem: r.problem, was });
  return !r.problem;
}

/** Hears about every task planned on this page, wherever the button was. */
export function usePlanned(hear: (news: News) => void) {
  const latest = useRef(hear);
  useEffect(() => { latest.current = hear; });
  useEffect(() => {
    const on = (e: Event) => latest.current((e as CustomEvent<News>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
}

export function PlannedToast() {
  const [news, setNews] = useState<News | null>(null);
  usePlanned(setNews);
  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => setNews(null), 7000);
    return () => clearTimeout(timer);
  }, [news]);
  if (!news) return null;
  const words = "problem" in news ? news.problem : news.day === null ? "Back with no day" : news.day === perthToday() ? "Planned for today" : `Planned for ${shortDay(news.day)}. It comes back that day`;
  return (
    <div className="tb-toast" role="status" key={`${news.ref.id}${news.ref.key}${"day" in news ? news.day : "x"}`}>
      <span>{words}</span>
      {"problem" in news || ((news.ref.key === "next" || news.ref.key === "check") && !news.was) ? null : <button type="button" onClick={() => void planFor(news.ref, news.was, news.day)}>Undo</button>}
    </div>
  );
}

/** The days to pick from: Tomorrow, Monday, In a week, or any date. */
export function DayChoices({ onPick, was = null }: { onPick: (day: string) => void; was?: string | null }) {
  const today = perthToday();
  return (
    <span className="lt-days">
      {laterChoices(today).map((c) => <button key={c.label} type="button" className="tb-chip" onClick={() => onPick(c.day)}>{c.label}</button>)}
      <label className="tb-chip lt-date">Pick a day<input type="date" min={today} defaultValue={was ?? ""} aria-label="Pick a day"
        onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the box itself still works */ } }}
        onChange={(e) => { if (e.target.value >= today && e.target.value.startsWith("20")) onPick(e.target.value); }} /></label>
    </span>
  );
}

/** "Later" on a task: it leaves the list and comes back on the day. */
export function Later({ task, was = null, label = "Later", onPlanned }: { task: PlanRef; was?: string | null; label?: string; onPlanned?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={`lt${open ? " open" : ""}`}>
      <button type="button" className="lt-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}><CalendarClock aria-hidden="true" />{label}</button>
      {open ? <DayChoices was={was} onPick={(day) => { setOpen(false); onPlanned?.(); void planFor(task, day, was); }} /> : null}
    </span>
  );
}

/** A task waiting for its day, on the business's own page and card, with the way back. */
export function PlannedLine({ task, day }: { task: PlanRef; day: string }) {
  return (
    <p className="lt-line"><CalendarClock aria-hidden="true" /><span><b>{shortDay(day)}</b> {task.title}</span>
      <Later task={task} was={day} label="Another day" />
      <button type="button" className="tb-chip" onClick={() => void planFor(task, null, day)}>Do it now</button></p>
  );
}
