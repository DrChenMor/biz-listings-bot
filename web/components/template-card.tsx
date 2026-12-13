"use client";

import { type ReactNode, useRef, useState } from "react";
import { PLACEHOLDER, tidyPlaceholders, VARIABLES } from "@/lib/templates";

/** Text with its {{names}} shown as friendly chips ("First name"), and [blanks] marked for Tom to fill. */
function Pretty({ text }: { text: string }) {
  const tidy = tidyPlaceholders(text);
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of tidy.matchAll(new RegExp(`${PLACEHOLDER.source}|\\[[^\\]\\n]+\\]`, "g"))) {
    parts.push(tidy.slice(at, m.index));
    const v = m[1] ? VARIABLES.find((x) => x.key === m[1]) : null;
    parts.push(m[1]
      ? <span key={m.index} className={`ph${v ? "" : " bad"}`}>{v?.label ?? m[1].replace(/_/g, " ")}</span>
      : <span key={m.index} className="ph blank">{m[0].slice(1, -1)}</span>);
    at = (m.index ?? 0) + m[0].length;
  }
  parts.push(tidy.slice(at));
  return <>{parts}</>;
}

/**
 * One template: a single line with a preview until Tom opens it. Inside, the name buttons put a name where the cursor
 * is, so nobody has to type curly brackets (typed ones are forgiven anyway, and tidied on save).
 */
export function TemplateCard({ id, name, when, stats, subject, body, edited, startOpen, save, reset }: {
  id: string; name: string; when: string; stats: string | null; subject: string; body: string; edited: boolean; startOpen: boolean;
  save: (form: FormData) => Promise<void>; reset: (form: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(startOpen);
  const [subj, setSubj] = useState(subject);
  const [text, setText] = useState(body);
  const last = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const changed = subj !== subject || text !== body;
  const unknown = [...new Set([...tidyPlaceholders(subj + "\n" + text).matchAll(PLACEHOLDER)].map((m) => m[1]).filter((k) => !VARIABLES.some((v) => v.key === k)))];

  function insert(key: string) {
    const field = last.current ?? bodyRef.current;
    if (!field) return;
    const token = `{{${key}}}`;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    const next = field.value.slice(0, start) + token + field.value.slice(end);
    if (field.name === "subject") setSubj(next); else setText(next);
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(start + token.length, start + token.length); });
  }

  return (
    <section className={`tc${open ? " open" : ""}`} id={id}>
      <button type="button" className="tc-row" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="tc-main">
          <span className="tc-name">{name}<span className={`tc-tag${edited ? " mine" : ""}`}>{edited ? "Tom's wording" : "Starting version"}</span>{changed ? <span className="tc-tag dirty">Not saved</span> : null}</span>
          <span className="tc-when">{when}{stats ? ` · ${stats}` : ""}</span>
          <span className="tc-preview"><b><Pretty text={subj} /></b> · <Pretty text={text.replace(/\s+/g, " ").slice(0, 170)} /></span>
        </span>
        <svg className="tc-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div className="tc-more">
        <div>
          <form action={save} className="tc-body stack">
            <input type="hidden" name="key" value={id} />
            <label className="field">Subject<span className="lsub">For a new email. A reply keeps the thread&apos;s subject.</span>
              <input className="input" name="subject" value={subj} onChange={(e) => setSubj(e.target.value)} onFocus={(e) => { last.current = e.currentTarget; }} required />
            </label>
            <label className="field">Email
              <textarea ref={bodyRef} className="input" name="body" value={text} onChange={(e) => setText(e.target.value)} onFocus={(e) => { last.current = e.currentTarget; }}
                rows={Math.min(16, text.split("\n").length + 2)} required />
            </label>
            <div className="tc-chips" aria-label="Add a name">
              <span className="lsub">Tap to add:</span>
              {VARIABLES.map((v) => (
                <button key={v.key} type="button" className="tc-chip" title={v.means} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(v.key)}>+ {v.label}</button>
              ))}
            </div>
            {unknown.length ? <p className="lsub warn">The desk doesn&apos;t know {unknown.map((k) => `"${k.replace(/_/g, " ")}"`).join(", ")}. Use a button above instead.</p> : null}
            <div className="tc-look"><span className="lsub">How it reads</span><p><Pretty text={text} /></p></div>
            <span className="actions">
              <button type="submit" className="btn primary" disabled={!changed || unknown.length > 0}>Save</button>
              {changed ? <button type="button" className="plain dark" onClick={() => { setSubj(subject); setText(body); }}>Undo my changes</button> : null}
            </span>
          </form>
          {edited ? (
            <form action={reset} className="tc-reset"><input type="hidden" name="key" value={id} /><button type="submit" className="plain dark">Back to the starting version</button></form>
          ) : null}
        </div>
      </div>
    </section>
  );
}
