"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { addDays } from "@/lib/agenda-rules";
import { daysBetween, type Entry, shortDay, type Span, weekday } from "@/lib/schedule";
import { tone } from "@/lib/stage-look";

export type Lane = { id: string; name: string; stage: string; href: string; who: string; live: boolean; group: string; spans: Span[]; back: { day: string; text: string } | null };

const RANGES = { "2 weeks": [9, 5], Month: [21, 10], "3 months": [70, 21] } as const; // days before and after today
type Range = keyof typeof RANGES;

/**
 * The timeline: one line a business, a bar in its stage's colour for as long as it was there, and what's next on the
 * right of today. Drawn only from recorded days.
 */
export function TimelineBoard({ lanes, entries, today, limit, onAll }: { lanes: Lane[]; entries: Entry[]; today: string; limit?: number; onAll?: () => void }) {
  const [range, setRange] = useState<Range>("Month");
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const saved = localStorage.getItem("tl-range");
    if (saved && saved in RANGES) setRange(saved as Range);
    else if (window.matchMedia("(max-width: 620px)").matches) setRange("2 weeks");
  }, []);
  const [before, after] = RANGES[range];
  const total = before + after;
  const from = addDays(today, shift - before), to = addDays(from, total);
  /** Where the start of a day sits, 0 to 100. */
  const x = (day: string) => (daysBetween(from, day) / total) * 100;
  const every = range === "2 weeks" ? 1 : 7;
  const ticks = Array.from({ length: total }, (_, i) => addDays(from, i)).filter((d) => every === 1 || weekday(d) === 0).filter((_, i) => range !== "3 months" || i % 2 === 0);
  const shown = limit ? lanes.slice(0, limit) : lanes;

  return (
    <div className={`tl r-${every === 1 ? "short" : "long"}`}>
      <div className="cal-bar">
        <div className="cal-nav">
          <button type="button" aria-label="Earlier" onClick={() => setShift((s) => s - Math.round(total / 2))}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" className="cal-today" onClick={() => setShift(0)}>Today</button>
          <button type="button" aria-label="Later" onClick={() => setShift((s) => s + Math.round(total / 2))}><ChevronRight aria-hidden="true" /></button>
          <h2>{shortDay(from)} to {shortDay(addDays(to, -1))}</h2>
        </div>
        <div className="seg" role="group" aria-label="How much time to show">
          {(Object.keys(RANGES) as Range[]).map((r) => <button key={r} type="button" aria-pressed={range === r} onClick={() => { setRange(r); setShift(0); localStorage.setItem("tl-range", r); }}>{r}</button>)}
        </div>
      </div>
      {shown.length ? (
        <div className="tl-rows">
          <div className="tl-scale" aria-hidden="true"><span /><div>{ticks.map((d) => <i key={d} style={{ left: `${x(d)}%` }} className={d === today ? "now" : ""}>{every === 1 ? Number(d.slice(8)) : shortDay(d)}</i>)}</div></div>
          {shown.map((l) => {
            const next = entries.filter((e) => e.deal?.id === l.id && e.day && e.day >= today && e.kind !== "prep" && e.day < to);
            const spans = l.spans.filter((s) => s.to > from && s.from < to);
            const words = l.spans.length ? l.spans.map((s) => `${s.stage} from ${shortDay(s.from)}`).join(", ") : "no recorded days yet";
            return (
              <Link key={l.id} href={l.href} className="tl-row" style={{ "--tone": tone(l.stage) } as React.CSSProperties} aria-label={`${l.name}: ${words}. Now ${l.stage}.`}>
                <span className="tl-name"><b>{l.name}</b><small><i aria-hidden="true" />{l.stage}<em className={l.live ? "live" : l.who === "You" ? "you" : ""}>{l.who}</em></small></span>
                <span className="tl-track">
                  {today >= from && today < to ? <span className="tl-now" style={{ left: `${x(today) + 50 / total}%` }} /> : null}
                  {spans.map((s) => {
                    const left = Math.max(0, x(s.from)), right = Math.min(100, s.to === today ? x(today) + 50 / total : x(s.to));
                    const n = daysBetween(s.from, s.to);
                    return right > left ? (
                      <span key={s.stage + s.from} className={`tl-bar${s.fades ? " fades" : ""}${s.from < from ? " cut" : ""}`} style={{ left: `${left}%`, width: `${right - left}%`, "--tone": tone(s.stage) } as React.CSSProperties}
                        title={`${s.stage}: ${shortDay(s.from)} to ${s.to === today ? "today" : shortDay(s.to)}, ${n} ${n === 1 ? "day" : "days"}${s.fades ? `. Now ${l.stage}; the day it moved isn't recorded` : ""}`}>
                        {(right - left) > 11 ? s.stage : ""}
                      </span>
                    ) : null;
                  })}
                  {!l.spans.length && today >= from && today < to ? <span className="tl-none">No recorded days yet</span> : null}
                  {l.back && l.back.day > today && l.back.day < to && !next.length ? <>
                    <span className="tl-wait" style={{ left: `${Math.max(0, x(today) + 50 / total)}%`, width: `${x(l.back.day) + 50 / total - Math.max(0, x(today) + 50 / total)}%` }} />
                    <span className="tl-mark back" style={{ left: `${x(l.back.day) + 50 / total}%` }} title={`${shortDay(l.back.day)}: ${l.back.text}`} /></> : null}
                  {next.filter((e) => e.day! >= from).map((e) => <span key={e.uid} className={`tl-mark ${e.kind === "meeting" ? "meet" : "task"}`} style={{ left: `${x(e.day!) + 50 / total}%` }} title={`${shortDay(e.day!)}: ${e.title}`} />)}
                </span>
              </Link>
            );
          })}
        </div>
      ) : <p className="dc-none">No business in the pipeline yet.</p>}
      <div className="tl-foot">
        <p className="tl-key"><span><i className="tl-mark task" />Your task</span><span><i className="tl-mark meet" />Meeting</span><span><i className="tl-mark back" />Waiting until</span></p>
        {limit && lanes.length > limit ? <button type="button" className="btn" onClick={onAll}>Show all {lanes.length}</button> : null}
      </div>
    </div>
  );
}
