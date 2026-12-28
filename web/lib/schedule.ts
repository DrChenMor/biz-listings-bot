/**
 * The control room's days: planning a task for a day, the calendar's grids, and each business's stages over time for the
 * timeline. Only from dates the desk has: a day nobody recorded is left out, never guessed. Pure, so the tests run it.
 */
import { addDays } from "./agenda-rules.ts";

export const DAY = /^\d{4}-\d{2}-\d{2}$/;

// ---- Planning a task for a day. An agent's task keeps the day on its own row; every other kind has a row in settings,
// one a task, so two people planning at the same time never overwrite each other.
export const PLAN = "plan:";
export type Plan = { id: string; key: string; due: string; title: string; by: string };
export const planRow = (id: string, key: string) => `${PLAN}${id}|${key}`;

export function readPlan(value: string | null | undefined): Plan | null {
  try {
    const p = JSON.parse(value ?? "") as Plan;
    return p && typeof p.id === "string" && typeof p.key === "string" && DAY.test(p.due) ? { id: p.id, key: p.key, due: p.due, title: String(p.title ?? ""), by: String(p.by ?? "") } : null;
  } catch { return null; }
}

/** Why a day can't be used, or null. */
export function dayProblem(day: string, today: string): string | null {
  if (!DAY.test(day) || Number.isNaN(Date.parse(`${day}T12:00:00Z`)) || addDays(day, 0) !== day) return "That isn't a day.";
  if (day < today) return "That day has passed.";
  if (day > addDays(today, 366)) return "That's more than a year away.";
  return null;
}

/** The quick choices on Later. */
export function laterChoices(today: string): { label: string; day: string }[] {
  const monday = addDays(today, 7 - weekday(today));
  const all = [{ label: "Tomorrow", day: addDays(today, 1) }, { label: "Monday", day: monday }, { label: "In a week", day: addDays(today, 7) }];
  return all.filter((c, i) => all.findIndex((d) => d.day === c.day) === i);
}

/** One thing on the calendar, or a task with no day yet. key: what a new day is saved under; without one it can't be moved here. */
export type Entry = {
  uid: string; day: string | null; time?: string; kind: "task" | "meeting" | "next" | "prep" | "google" | "back"; title: string;
  deal: { id: string; name: string; stage: string | null; href: string } | null;
  key?: string; href?: string; external?: boolean;
};
export type PlanRef = { id: string; key: string; title: string };

// ---- The calendar.
export type View = "week" | "two" | "month" | "list";
/** Monday is 0. */
export const weekday = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

/** The days a view shows. A week, two weeks and a month start on a Monday; the list is the 30 days from that day. */
export function viewDays(view: View, at: string): string[] {
  const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));
  if (view === "list") return days(at, 30);
  if (view !== "month") return days(addDays(at, -weekday(at)), view === "week" ? 7 : 14);
  const first = `${at.slice(0, 7)}-01`;
  const from = addDays(first, -weekday(first));
  const last = addDays(moveMonth(first, 1), -1);
  const weeks = Math.ceil((weekday(first) + Number(last.slice(8))) / 7);
  return days(from, weeks * 7);
}

function moveMonth(first: string, by: number): string {
  const d = new Date(`${first.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
}

/** Earlier and Later. */
export function step(view: View, at: string, by: 1 | -1): string {
  return view === "month" ? moveMonth(at, by) : addDays(at, by * { week: 7, two: 14, list: 30 }[view]);
}

const say = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-AU", { ...o, timeZone: "UTC" });
export const shortDay = (day: string) => say(day, { day: "numeric", month: "short" });

/** "December 2026", or "28 Dec to 3 Jan". */
export function viewTitle(view: View, at: string): string {
  if (view === "month") return say(at, { month: "long", year: "numeric" });
  const days = viewDays(view, at);
  return `${shortDay(days[0])} to ${shortDay(days[days.length - 1])}`;
}

// ---- The timeline.
export type Span = { stage: string; from: string; to: string;
  /** The business is at another stage now, and the day it moved there isn't recorded: the bar fades out. */
  fades?: boolean };

const MOVED = /^(?:Moved (?:it |back )?to|Moved the deal to|The tracker moved this to) (.+?)[.:]?(?:\s\(.*)?$/;

/** The stage a line of history says it moved to, or null. */
export function movedTo(text: string, stages: string[]): string | null {
  if (/^Interested: added to the Shortlist/.test(text)) return "Shortlist";
  const m = MOVED.exec(text.trim());
  return m && stages.includes(m[1]) ? m[1] : null;
}

/** The stages a business went through, from its history and the day it was approached. Nothing recorded: no spans. */
export function stageSpans(p: { history: { at: string; text: string }[]; approachedOn: string | null; stage: string; today: string; stages: string[] }): Span[] {
  const day = (at: string) => new Date(Date.parse(at) + 8 * 3600_000).toISOString().slice(0, 10); // Perth
  const moves = p.history.flatMap((h) => { const stage = movedTo(h.text, p.stages); return stage ? [{ stage, day: day(h.at), at: h.at }] : []; })
    .sort((a, b) => a.at.localeCompare(b.at)).map(({ stage, day: d }) => ({ stage, day: d }));
  if (p.approachedOn && p.approachedOn <= p.today && !moves.some((m) => m.stage === "Approached" && m.day <= p.approachedOn!)) {
    const later = moves.findIndex((m) => m.day > p.approachedOn!);
    // Only when nothing further along is recorded before it: then it was at an earlier stage that day.
    const before = later < 0 ? moves : moves.slice(0, later);
    if (before.every((m) => m.stage === "Shortlist")) moves.splice(before.length, 0, { stage: "Approached", day: p.approachedOn });
  }
  const out: Span[] = [];
  for (const m of moves) {
    const last = out[out.length - 1];
    if (last?.stage === m.stage) continue;
    if (last) last.to = m.day;
    if (last && last.from === last.to) out.pop(); // there for less than a day
    if (out[out.length - 1]?.stage === m.stage) { out[out.length - 1].to = p.today; continue; }
    out.push({ stage: m.stage, from: m.day, to: p.today });
  }
  const now = out[out.length - 1];
  if (now && now.stage !== p.stage) now.fades = true;
  return out;
}

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
