"use client";

import { MessageSquarePlus } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { comesBackAfter, needsWords, type Outcome, OUTCOMES, usualDay, workdays } from "@/lib/happened";
import { tellDesk, type Undo, untellDesk } from "@/lib/happened-actions";
import { shortDay, weekday } from "@/lib/schedule";
import { addDays } from "@/lib/agenda-rules";
import { perthToday } from "./later";

type Said = { words: string; undo?: Undo | null };
const EVENT = "desk:told";
const say = (detail: Said) => window.dispatchEvent(new CustomEvent<Said>(EVENT, { detail }));
const dayWords = (day: string) => `${new Date(`${day}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", timeZone: "UTC" })} ${shortDay(day)}`;

/**
 * "What happened?", the same on every card: one tap for how it went, a few words, and the day it comes back. It becomes
 * the deal's note, so the next step starts from what really happened. task: the job or question it's said on.
 */
export function Happened({ id, task = null, label = "What happened?", start = false, main = false, plain = false, onSaved }: {
  id: string; task?: { key: string; title: string } | null; label?: string; start?: boolean; main?: boolean; plain?: boolean;
  /** Told once it's saved: whether the task leaves the list, and an email to open (when he said he's passing). */
  onSaved?: (leaves: boolean) => void;
}) {
  const [open, setOpen] = useState(start);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [words, setWords] = useState("");
  const [day, setDay] = useState<string | null>(null);
  const [state, setState] = useState<"" | "saving" | string>("");
  const router = useRouter();
  const path = usePathname();
  const today = perthToday();
  const picked = OUTCOMES.find((o) => o.key === outcome) ?? null;

  function pick(o: Outcome) { setOutcome(o); setDay(usualDay(o, today)); setState(""); }
  function shut() { setOpen(start); setOutcome(null); setWords(""); setDay(null); setState(""); }

  async function save() {
    if (!outcome) return;
    if (needsWords(outcome) && !words.trim()) { setState(outcome === "spoke" ? "Write what they said, in a few words." : "Write what happened, in a few words."); return; }
    setState("saving");
    const r = await tellDesk({ id, ref: task, outcome, words, day }).catch(() => ({ problem: "It didn't save. Check your connection and try again." }) as Awaited<ReturnType<typeof tellDesk>>);
    if (r.problem) { setState(r.problem); return; }
    const later = Boolean(r.day && r.day > today);
    say({ words: r.passed ? "Saved, and moved to Passed" : r.day ? `Saved. Back on your list ${dayWords(r.day)}` : "Saved on the business", undo: r.undo });
    shut();
    setOpen(false);
    onSaved?.(later || outcome === "spoke");
    if (r.passed) router.replace(`${path}?cheer=${r.compose ? `pass&compose=${r.compose}` : "passed"}`, { scroll: false });
    else router.refresh();
  }

  if (!open) return <button type="button" className={main ? "btn primary hp-btn" : "btn hp-btn"} aria-expanded={false} onClick={() => setOpen(true)}>{plain ? null : <MessageSquarePlus aria-hidden="true" />}{label}</button>;

  const monday = addDays(today, 7 - weekday(today));
  const days = [{ label: "Tomorrow", day: addDays(today, 1) }, { label: "Next", day: workdays(today, 1) }, { label: "In 2 days", day: workdays(today, 2) }, { label: "Monday", day: monday }, { label: "In a week", day: addDays(today, 7) }]
    .map((d) => (d.label === "Next" || (d.label === "In 2 days" && d.day !== addDays(today, 2)) ? { ...d, label: dayWords(d.day) } : d)).filter((d, i, all) => all.findIndex((x) => x.day === d.day) === i);
  const other = day && !days.some((d) => d.day === day) ? day : null;
  return (
    <div className="hp" role="group" aria-label="What happened?">
      <b className="hp-q">What happened?</b>
      <div className="hp-row">
        {OUTCOMES.map((o) => <button key={o.key} type="button" className="tb-chip" aria-pressed={outcome === o.key} onClick={() => pick(o.key)}>{o.label}</button>)}
      </div>
      {picked ? (
        <form className="hp-more" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <textarea className="input" rows={2} maxLength={300} autoFocus value={words} onChange={(e) => { setWords(e.target.value); if (state !== "saving") setState(""); }} placeholder={picked.hint} aria-label={picked.hint}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); } }} />
          <span className="hp-q">{comesBackAfter(picked.key) ? "Bring it back" : "Remind me"}</span>
          <div className="hp-row">
            {comesBackAfter(picked.key) ? null : <button type="button" className="tb-chip" aria-pressed={!day} onClick={() => setDay(null)}>No reminder</button>}
            {days.map((d) => <button key={d.day} type="button" className="tb-chip" aria-pressed={day === d.day} onClick={() => setDay(d.day)}>{d.label}</button>)}
            <label className={`tb-chip lt-date${other ? " on" : ""}`}>{other ? dayWords(other) : "Pick a day"}<input type="date" min={today} aria-label="Pick a day" value={other ?? ""}
              onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the box itself still works */ } }}
              onChange={(e) => { if (e.target.value >= today && e.target.value.startsWith("20")) setDay(e.target.value); }} /></label>
          </div>
          {state && state !== "saving" ? <p className="hp-bad" role="alert">{state}</p> : null}
          <div className="hp-end">
            <button type="submit" className="btn primary" disabled={state === "saving"}>{state === "saving" ? "Saving…" : "Save"}</button>
            <button type="button" className="btn" onClick={shut}>Cancel</button>
          </div>
        </form>
      ) : start ? null : <button type="button" className="tb-why-cancel" onClick={shut}>Cancel</button>}
    </div>
  );
}

/** What was just saved, at the bottom of the page, with an Undo. */
export function HappenedToast() {
  const [said, setSaid] = useState<Said | null>(null);
  const router = useRouter();
  useEffect(() => {
    const on = (e: Event) => setSaid((e as CustomEvent<Said>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(null), 9000);
    return () => clearTimeout(timer);
  }, [said]);
  if (!said) return null;
  const undo = said.undo;
  return (
    <div className="tb-toast" role="status" key={said.words}>
      <span>{said.words}</span>
      {undo ? <button type="button" onClick={() => { setSaid({ words: "Taking it back…" }); void untellDesk(undo).then(() => { setSaid({ words: "Taken back" }); router.refresh(); }, () => setSaid({ words: "That didn't undo. Open the business to change the note." })); }}>Undo</button> : null}
    </div>
  );
}
