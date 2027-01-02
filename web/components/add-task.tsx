"use client";

import { Bot, CalendarDays, ListPlus, Plus, X } from "lucide-react";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { askOnDeal } from "@/lib/actions";
import { shortDay } from "@/lib/schedule";
import { perthToday } from "./later";

/** The two places a task can go. His own list comes first, so Enter never starts an agent. */
function Buttons() {
  const { pending, data } = useFormStatus();
  const to = pending ? data?.get("to") : null;
  return (
    <span className="at-go">
      <button type="submit" name="to" value="me" className="btn primary" disabled={pending}><ListPlus aria-hidden="true" />{to === "me" ? "Adding…" : "I'll do it"}</button>
      <button type="submit" name="to" value="agents" className="btn" disabled={pending}><Bot aria-hidden="true" />{to === "agents" ? "Sending…" : "Agents do it"}</button>
    </span>
  );
}

/** Type a task, a day if there is one, and say who does it: him (no agent touches it) or the agents. */
function AddTask({ id, back, businesses }: { id?: string; back: string; businesses?: { id: string; name: string }[] }) {
  const [day, setDay] = useState("");
  return (
    <form action={askOnDeal} className="at">
      <input type="hidden" name="back" value={back} />
      {id ? <input type="hidden" name="id" value={id} /> : (
        <select name="id" required defaultValue="" aria-label="Which business">
          <option value="" disabled>Which business?</option>
          {businesses?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      )}
      <input className="input" name="text" maxLength={300} required placeholder="Add a task…" aria-label="The task" />
      <span className="at-row">
        <label className={`lt-btn lt-date${day ? " on" : ""}`}><CalendarDays aria-hidden="true" />{day ? shortDay(day) : "Any day"}
          <input type="date" name="day" value={day} min={perthToday()} aria-label="The day to do it" onChange={(e) => setDay(e.target.value)}
            onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the box itself still works */ } }} /></label>
        <Buttons />
      </span>
    </form>
  );
}

/** A button that opens the form in place. On the Dashboard he picks the business too. */
export function AddTaskFold({ id, back = "/#todo", businesses }: { id?: string; back?: string; businesses?: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`at-fold${open ? " open" : ""}`}>
      <button type="button" className={id ? "btn at-open" : "cr-open at-open"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}{open ? "Close" : "Add a task"}</button>
      {open ? <AddTask id={id} back={back} businesses={businesses} /> : null}
    </div>
  );
}
