"use client";

import { useState } from "react";
import { storyFeedback } from "@/lib/brain-actions";

/**
 * "Not right" on anything an agent did (a filed email, a note, a stage): one line saying what's wrong, saved with the
 * deal, the agent and the exact item. The agents read it as a lesson, and Maia's check-up counts them for Chen. It
 * replaces WhatsApp screenshots (Tom's notes, 16 Dec).
 */
export function NotRight({ business, agent, item, label = "Not right?", hint = "What's wrong? e.g. wrong deal" }:
  { business: string; agent: string; item: string; label?: string; hint?: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="notright-open" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form action={storyFeedback} className="notright">
      <input type="hidden" name="business" value={business} />
      <input type="hidden" name="agent" value={agent} />
      <input type="hidden" name="answer" value="no" />
      <input type="hidden" name="question" value={item.slice(0, 300)} />
      <input className="input small" name="why" autoFocus required maxLength={300} placeholder={hint} aria-label={hint} />
      <button type="submit" className="btn small">Tell the agents</button>
      <button type="button" className="plain dark" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}
