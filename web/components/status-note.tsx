"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { saveStatusNote } from "@/lib/actions";

const ago = (iso: string) => {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

// An agent's new step keeps Tom's own line under it for a week: "Follow-up 2 sent · Tom, 14 Dec: spoke to BR".
const KEPT = / · ((?:Tom|Chen), \d{1,2} [A-Z][a-z]{2}: .+)$/;
const latest = (note: string) => note.replace(KEPT, "");
const kept = (note: string) => KEPT.exec(note)?.[1] ?? null;

/**
 * The status line on a business: where it really stands inside its stage. Click to write or change it; Enter saves,
 * Escape cancels. Every saved note is also kept in the business's History and on the Log, so older notes aren't lost.
 * Clicking away from an untouched note closes it; clicking away from a changed one asks to save it first.
 */
export function StatusNote({ id, note, at, by, compact = false }: { id: string; note: string | null; at: string | null; by: string | null; compact?: boolean }) {
  const [shown, setShown] = useState({ note, at, by });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note ?? "");
  const [ask, setAsk] = useState(false);
  const [state, setState] = useState<"" | "saving" | "saved" | "failed">("");
  const [, start] = useTransition();
  const router = useRouter();
  const path = usePathname();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // A button on the page, or an agent, changed it meanwhile.
  useEffect(() => { setShown({ note, at, by }); }, [note, at, by]);
  const dirty = editing && draft.trim() !== (shown.note ?? "");

  function close() {
    setDraft(shown.note ?? "");
    setEditing(false);
    setAsk(false);
    setState("");
  }

  function save() {
    const text = draft.trim();
    if (text === (shown.note ?? "")) { close(); return; }
    setState("saving");
    setAsk(false);
    start(async () => {
      const result = await saveStatusNote(id, text).catch(() => ({ ok: false as const, at: undefined, by: undefined, passed: false, compose: null }));
      if (result.ok) {
        setShown({ note: text || null, at: text ? result.at ?? null : null, by: text ? result.by ?? null : null });
        setEditing(false);
        setState("saved");
        setTimeout(() => setState(""), 3000);
        // "I will pass on this one" moves the deal, and opens the email to the broker.
        if (result.passed) router.replace(`${path}?cheer=${result.compose ? `pass&compose=${result.compose}` : "passed"}`, { scroll: false });
      } else {
        setState("failed");
      }
    });
  }

  // While a changed note is open, a click anywhere else (a link, another button, the page) is held back once and the
  // note asks to be saved, so nothing typed is lost by accident.
  useEffect(() => {
    if (!dirty) return;
    const hold = (event: MouseEvent) => {
      if (box.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      setAsk(true);
      input.current?.focus();
    };
    const leaving = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    document.addEventListener("click", hold, true);
    window.addEventListener("beforeunload", leaving);
    return () => {
      document.removeEventListener("click", hold, true);
      window.removeEventListener("beforeunload", leaving);
    };
  }, [dirty]);

  // Keeps the focus in the note when its own buttons are pressed, so pressing them doesn't count as clicking away.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  if (editing) {
    return (
      <div ref={box} className={compact ? "snote editing compact" : "snote editing"}
        onBlur={(e) => {
          if (box.current?.contains(e.relatedTarget as Node)) return;
          if (!dirty) close();
        }}>
        <div className="snoterow">
          <input ref={input} className="input" autoFocus value={draft} maxLength={200} aria-label="Status note"
            placeholder="e.g. Meeting Fri 11 Dec with the broker about the offer"
            onChange={(e) => { setDraft(e.target.value); setAsk(false); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } if (e.key === "Escape") close(); }} />
          <button type="button" className="btn primary" onMouseDown={keepFocus} onClick={save} disabled={state === "saving"}>
            {state === "saving" ? "Saving…" : "Save"}</button>
        </div>
        {ask ? (
          <div className="snoteask" role="alert">
            <span>This note isn&apos;t saved yet.</span>
            <button type="button" className="btn primary" onMouseDown={keepFocus} onClick={save}>Save it</button>
            <button type="button" className="btn" onMouseDown={keepFocus} onClick={close}>Discard</button>
          </div>
        ) : state === "failed" ? <span className="lsub sbad" role="alert">Didn&apos;t save. Try again.</span>
          : <span className="lsub snotehint">Saved notes are kept in the <Link href={`/b/${encodeURIComponent(id)}#history`} onMouseDown={keepFocus}>History</Link> and on the Log.</span>}
      </div>
    );
  }
  return (
    <button type="button" className={compact ? "snote compact" : "snote"} onClick={() => { setDraft(shown.note ?? ""); setEditing(true); }}
      title={shown.note ? "Change the status note" : "Add a status note"}>
      {shown.note ? <><span className="snotetext">{latest(shown.note)}</span>
        {kept(shown.note) ? <span className="lsub snotekept"> · {kept(shown.note)}</span> : null}
        {shown.at ? <span className="lsub"> · {ago(shown.at)}{shown.by ? ` by ${shown.by}` : ""}</span> : null}</>
        : <span className="lsub">+ Status note</span>}
      {state === "saved" ? <span className="ssaved" role="status"> Saved ✓ · added to the History</span> : null}
    </button>
  );
}
