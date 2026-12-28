"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { askDesk } from "@/lib/actions";
import { ChatText } from "@/lib/chat-text";
import { Feedback } from "./feedback";
import { Orb } from "./orb";

export type ChatMessage = {
  id: number; text: string; by: string; ago: string; answer: string; pending: boolean; failed: boolean; looked: string | null;
  deals: { id: string; name: string; href: string }[];
  link: { href: string; label: string } | null;
};

/**
 * Ask Maia as a chat (Tom, 17 Dec): one line until it's opened, then his questions on the right and Maia's answers on
 * the left, newest at the bottom, the box to type in under them. It stays open or closed the way it was left.
 */
export function MaiaChat({ messages }: { messages: ChatMessage[] }) {
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (localStorage.getItem("maia-open") === "1" || window.location.hash === "#tell") setOpen(true);
  }, []);
  useEffect(() => {
    if (open && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [open, messages.length]);
  useEffect(() => setSending(false), [messages.length]); // his message is in the chat: the next one can go
  function toggle() {
    setOpen((o) => { localStorage.setItem("maia-open", o ? "0" : "1"); return !o; });
  }
  const latest = messages[messages.length - 1];
  const waiting = messages.some((m) => m.pending);

  return (
    <section className={`card maia${open ? " open" : ""}`} id="tell">
      <button type="button" className="maia-top" onClick={toggle} aria-expanded={open} aria-controls="maia-chat">
        <Orb size={44} busy={waiting} />
        <span className="maia-who">
          <span className="maia-name">Ask Maia <span className="lsub inline">the agents&apos; manager</span></span>
          <span className="maia-last">
            {waiting ? "Maia is on your question…" : latest ? `Last: “${latest.text.slice(0, 70)}${latest.text.length > 70 ? "…" : ""}”` : "Ask about the desk, give a standing order, or hand an agent a job."}
          </span>
        </span>
        <span className="tb-fold-btn">{open ? "Close" : "Open"}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></span>
      </button>

      {open ? (
        <div id="maia-chat">
          <div className="maia-log" ref={scroller} aria-live="polite">
            <div className="her-row"><Orb size={28} /><div className="bubble her">
              <ChatText text={"Hi, I'm Maia. I run the agent team. You can:\n- ask about a business, like **what did the broker say about the lease?**\n- ask what to do, like **which one should I look at first?**\n- give a standing order, like **never follow up on weekends**\n- hand out jobs, like **follow up with everyone who hasn't answered**\n\nI remember what we just talked about, so you can say **and the second one?**"} />
            </div></div>
            {messages.map((m) => (
              <div key={m.id} className="maia-pair">
                <div className="bubble me"><span>{m.text}</span><span className="bubble-meta">{m.by} · {m.ago}</span></div>
                <div className="her-row"><Orb size={28} busy={m.pending} label={m.pending ? "Maia is working on it" : undefined} />
                <div className={`bubble her${m.pending ? " pending" : ""}${m.failed ? " failed" : ""}`}>
                  <ChatText text={m.answer} />
                  {m.looked ? <small className="maia-looked">{m.looked}</small> : null}
                  {m.deals.length ? (
                    <details className="maia-deals"><summary>Open the {m.deals.length} deal{m.deals.length === 1 ? "" : "s"}</summary>
                      <span className="deskdeallinks">{m.deals.map((d) => <Link key={d.id} className="chip" href={d.href}>{d.name}</Link>)}</span>
                    </details>
                  ) : null}
                  {m.link ? <Link className="qbtn" href={m.link.href}>{m.link.label}</Link> : null}
                  {m.pending ? null : <Feedback business="" agent="Maia" item={`Maia's answer to "${m.text.slice(0, 120)}": ${m.answer.slice(0, 150)}`}
                    about="Maia's answer" hint="What's off in her answer?" />}
                </div></div>
              </div>
            ))}
          </div>
          <form action={askDesk} className="maia-send" onSubmit={() => setSending(true)}>
            <input className="input" name="text" maxLength={500} required placeholder="Message Maia…" aria-label="Message Maia" autoComplete="off" />
            <button type="submit" className="btn primary" disabled={sending}>{sending ? "Sending…" : "Send"}</button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
