"use client";

/** A small ⓘ that explains something in plain words: on hover, and on tap (phones) through the native details box. */
export function Info({ text, label = "What this means" }: { text: string; label?: string }) {
  return (
    <details className="info" onClick={(e) => e.stopPropagation()}>
      <summary aria-label={label} title={text}>i</summary>
      <span className="info-pop" role="note">{text}</span>
    </details>
  );
}
