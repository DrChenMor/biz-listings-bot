"use client";

import { useState, useTransition } from "react";
import { saveStatusNote } from "@/lib/actions";

const ago = (iso: string) => {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

/**
 * The status line on a business: where it really stands inside its stage. Click to write or change it; Enter saves,
 * Escape cancels. Shows Saving… then Saved ✓, and keeps what was there if the save fails.
 */
export function StatusNote({ id, note, at, by, compact = false }: { id: string; note: string | null; at: string | null; by: string | null; compact?: boolean }) {
  const [shown, setShown] = useState({ note, at, by });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note ?? "");
  const [state, setState] = useState<"" | "saving" | "saved" | "failed">("");
  const [, start] = useTransition();

  function save() {
    const text = draft.trim();
    if (text === (shown.note ?? "")) { setEditing(false); return; }
    setState("saving");
    start(async () => {
      const result = await saveStatusNote(id, text).catch(() => ({ ok: false as const, at: undefined, by: undefined }));
      if (result.ok) {
        setShown({ note: text || null, at: text ? result.at ?? null : null, by: text ? result.by ?? null : null });
        setEditing(false);
        setState("saved");
        setTimeout(() => setState(""), 2500);
      } else {
        setState("failed");
      }
    });
  }

  if (editing) {
    return (
      <div className={compact ? "snote editing compact" : "snote editing"}>
        <input className="input" autoFocus value={draft} maxLength={200} aria-label="Status note"
          placeholder="e.g. Meeting Fri 11 Dec with the broker about the offer"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } if (e.key === "Escape") { setDraft(shown.note ?? ""); setEditing(false); } }} />
        <button type="button" className="btn" onClick={save} disabled={state === "saving"}>{state === "saving" ? "Saving…" : "Save"}</button>
        {state === "failed" ? <span className="lsub sbad" role="alert">Didn&apos;t save. Try again.</span> : null}
      </div>
    );
  }
  return (
    <button type="button" className={compact ? "snote compact" : "snote"} onClick={() => { setDraft(shown.note ?? ""); setEditing(true); }}
      title={shown.note ? "Change the status note" : "Add a status note"}>
      {shown.note ? <><span className="snotetext">{shown.note}</span>
        {shown.at ? <span className="lsub"> · {ago(shown.at)}{shown.by ? ` by ${shown.by}` : ""}</span> : null}</>
        : <span className="lsub">+ Status note</span>}
      {state === "saved" ? <span className="ssaved" role="status"> Saved ✓</span> : null}
    </button>
  );
}
