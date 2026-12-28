"use client";

import { useState } from "react";
import { passOnProposal } from "@/lib/actions";

const BLANK = /\[[^\]]*\]/;

/**
 * The agent's proposed email, with Tom's three answers side by side: send it (as it is, or after his edits), no (with why, so
 * the agent learns), or pass on the business, which moves the deal and opens the email that says so. Send waits until every [blank] is filled in.
 */
export function ProposalForm({ draft, business, body, back, since = "", canPass = true, approve, decline }: {
  draft: number; business: string; body: string; back: string; since?: string;
  /** The deal is still going, so a no can also mean passing on it. */
  canPass?: boolean;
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
          {saying ? null : <button type="button" className="btn" onClick={() => setSaying(true)}>No, don&apos;t send</button>}
          {canPass && !saying ? <button type="submit" formAction={passOnProposal} className="btn passbtn" formNoValidate>Pass on the business</button> : null}
        </span>
      </form>
      {saying ? (
        <form action={decline} className="actions">
          <input type="hidden" name="draft" value={draft} /><input type="hidden" name="id" value={business} /><input type="hidden" name="back" value={back} /><input type="hidden" name="since" value={since} />
          <input className="input" name="note" maxLength={300} placeholder="Why not? Say it your way (optional)" style={{ flex: "1 1 220px" }} aria-label="Why not" />
          <button type="submit" className="btn">Just don&apos;t send it</button>
          {canPass ? <button type="submit" name="pass" value="yes" className="btn passbtn">Pass on the business</button> : null}
        </form>
      ) : null}
    </div>
  );
}
