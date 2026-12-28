"use client";

import { useState } from "react";
import { judgeMove } from "@/lib/next-move-actions";
import { SaveButton } from "./save-button";

/** Chen's check of one next move while it's on trial: Right, or Not right with what it should be. */
export function MoveVote({ id, name, vote, changed }: { id: string; name: string; vote: { right: boolean; why: string | null; by: string } | null; changed: boolean }) {
  const [open, setOpen] = useState(false);
  if (vote && !changed && !open) {
    return (
      <form action={judgeMove} className="mv-said">
        <input type="hidden" name="business" value={id} /><input type="hidden" name="answer" value="clear" />
        <span className={vote.right ? "yes" : "no"}>{vote.right ? "Right" : `Not right${vote.why ? `: ${vote.why}` : ""}`}</span>
        <SaveButton className="linkish">Change</SaveButton>
      </form>
    );
  }
  if (open) {
    return (
      <form action={async (form) => { await judgeMove(form); setOpen(false); }} className="mv-why">
        <input type="hidden" name="business" value={id} /><input type="hidden" name="answer" value="no" />
        <input className="input" name="why" autoFocus maxLength={300} placeholder="What should it be?" aria-label={`What should the next move on ${name} be?`} />
        <div className="mv-two"><SaveButton>Save</SaveButton><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button></div>
      </form>
    );
  }
  return (
    <div className="mv-two">
      <form action={judgeMove}><input type="hidden" name="business" value={id} /><input type="hidden" name="answer" value="yes" /><SaveButton>Right</SaveButton></form>
      <button type="button" className="btn passbtn" onClick={() => setOpen(true)}>Not right</button>
    </div>
  );
}
