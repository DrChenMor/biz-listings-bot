import type { ReactNode } from "react";
import { blocks } from "./chat-blocks.ts";

/** **bold** inside a line. */
export function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
    .map((part, i) => (part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part));
}

export function ChatText({ text }: { text: string }) {
  return (
    <div className="chat-text">
      {blocks(text).map((b, i) => b.kind === "ul" ? <ul key={i}>{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>
        : b.kind === "ol" ? <ol key={i}>{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ol>
        : b.kind === "h" ? <p key={i} className="chat-h">{inline(b.text)}</p>
        : <p key={i}>{inline(b.text)}</p>)}
    </div>
  );
}
