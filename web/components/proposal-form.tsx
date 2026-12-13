"use client";

import { useState } from "react";

const BLANK = /\[[^\]]*\]/;

/**
 * The agent's proposed email, with Tom's three answers: send it (as it is, or after his edits), or no (with why, so the
 * agent learns). Send waits until every [blank] is filled in.
 */
export function ProposalForm({ draft, business, body, back, since = "", approve, decline }: {
  draft: number; business: string; body: string; back: string; since?: string;
  approve: (form: FormData) => Promise<void>; decline: (form: FormData) => Promise<void>;
}) {
  const [text, setText] = useState(body);
  const [saying, setSaying] = useState(false);
  const blank = BLANK.exec(text);
  return (
    <div className="proposal">
      <form action={approve} className="stack">
        <input type="hidden" name="draft" value={draft} /><input type="hidden" name="id" value={business} /><input type="hidden" name="back" value={back} /><input type="hidden" name="since" value={since} />
        <textarea className="input" name="body" rows={Math.min(14, text.split("\n").length + 1)} value={text} onChange={(e) => setText(e.target.value)} aria-label="The email the agent wrote" />
        {blank ? <span className="lsub warn">Fill in {blank[0]} first, or delete it.</span> : null}
        <span className="actions">
          <button type="submit" className="btn primary" disabled={Boolean(blank)}>{text.trim() === body.trim() ? "Yes, send it" : "Send my version"}</button>
          {saying ? null : <button type="button" className="plain dark" onClick={() => setSaying(true)}>No</button>}
        </span>
      </form>
      {saying ? (
        <form action={decline} className="actions">
          <input type="hidden" name="draft" value={draft} /><input type="hidden" name="id" value={business} /><input type="hidden" name="back" value={back} /><input type="hidden" name="since" value={since} />
          <input className="input" name="note" maxLength={300} placeholder="Why not? The agent learns from it (optional)" style={{ flex: "1 1 220px" }} aria-label="Why not" />
          <button type="submit" className="btn">Don&apos;t send</button>
        </form>
      ) : null}
    </div>
  );
}
