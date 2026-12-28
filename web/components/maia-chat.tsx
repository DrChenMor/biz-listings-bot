"use client";

import { ArrowUp, Check, ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { askDesk } from "@/lib/actions";
import { ChatText } from "@/lib/chat-text";
import { PAGES, type Starter } from "@/lib/desk-asks";
import { Feedback } from "./feedback";
import { Orb } from "./orb";
import { RefreshWhile } from "./refresh-while";

export type ChatMessage = {
  id: number; text: string; by: string; ago: string; answer: string; pending: boolean; failed: boolean;
  /** What she really did for it: one line, and each step. Null when there's nothing to show. */
  work: { line: string; steps: string[] } | null;
  /** The business whose page he asked from. */
  about: string | null;
  deals: { id: string; name: string; href: string }[];
  link: { href: string; label: string } | null;
};

const HELP = "- Ask about a business: **what did the broker say about the lease?**\n- Ask what to do: **which one should I look at first?**\n- Give a standing order: **never follow up on weekends**\n- Hand out jobs: **follow up with everyone who hasn't answered**\n\nShe remembers what you just talked about, so you can say **and the second one?**";

/** Opens and closes smoothly. Closed, nothing inside can be reached. */
function Grow({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return <div className={`mgrow${open ? " open" : ""}`} id={id} inert={!open}><div>{children}</div></div>;
}

/** One small closed row; a tap opens it. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={`mrow${open ? " open" : ""}`}>
      <button type="button" className="mrow-top" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>{label}<ChevronDown aria-hidden="true" /></button>
      <Grow open={open} id={id}><div className="mrow-in">{children}</div></Grow>
    </div>
  );
}

type Box = {
  box: RefObject<HTMLTextAreaElement | null>; text: string; setText: (t: string) => void; sending: boolean; ready: boolean;
  fill: (words: string) => void; send: () => void;
};

/** What's in the message box, and whether it's on its way. */
function useBox(latest: number | undefined): Box {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  // His message is in the chat: the box is free for the next one. Someone else's message leaves what he's typing alone.
  const sent = useRef(false);
  useEffect(() => {
    if (!sent.current) return;
    sent.current = false;
    setSending(false);
    setText("");
  }, [latest]);
  // The box grows with what's in it.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  return {
    box, text, setText, sending, ready: Boolean(text.trim()) && !sending,
    fill: (words) => { setText(words); box.current?.focus(); }, // for him to read, change and send
    send: () => { sent.current = true; setSending(true); },
  };
}

function Composer({ c, page, business, onSend }: { c: Box; page: string | null; business: string | null; onSend?: () => void }) {
  return (
    <form action={askDesk} className="maia-send" onSubmit={(e) => {
      if (!c.ready) return e.preventDefault();
      c.send();
      onSend?.();
    }}>
      {page ? <input type="hidden" name="page" value={page} /> : null}
      {business ? <input type="hidden" name="business" value={business} /> : null}
      <textarea ref={c.box} name="text" rows={1} maxLength={500} placeholder="Ask Maia" aria-label="Message Maia" autoComplete="off" enterKeyHint="send"
        value={c.text} readOnly={c.sending} onChange={(e) => c.setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }} />
      <button type="submit" className="maia-go" aria-disabled={!c.ready} aria-label={c.sending ? "Sending" : "Send"} title={c.sending ? "Sending" : "Send"}><ArrowUp aria-hidden="true" /></button>
    </form>
  );
}

const Starters = ({ list, fill }: { list: Starter[]; fill: (words: string) => void }) => (
  <div className="maia-starters">{list.map((s) => <button key={s.label} type="button" className="maia-pill" onClick={() => fill(s.ask)}><span>{s.label}</span></button>)}</div>
);

/** The messages. The newest question goes to the top with her answer under it: when it opens, and when either arrives. */
function Thread({ messages, open, again }: { messages: ChatMessage[]; open: boolean; again: (words: string) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const seen = useRef("");
  const latest = messages[messages.length - 1];
  const newest = `${latest.id}${latest.pending ? " waiting" : ""}`;
  useEffect(() => {
    const log = scroller.current;
    const last = log?.lastElementChild as HTMLElement | null;
    if (!open || !log || !last) return;
    const smooth = seen.current !== "" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    log.scrollTo({ top: last.offsetTop - 12, behavior: smooth ? "smooth" : "auto" });
    seen.current = newest;
  }, [open, newest]);
  return (
    <div className="maia-log" ref={scroller} aria-live="polite" tabIndex={0} role="log" aria-label="Your chat with Maia">
      {messages.map((m) => (
        <div key={m.id} className="maia-pair">
          <div className="maia-me"><p>{m.text}</p><small>{m.by} · {m.ago}{m.about ? ` · on ${m.about}` : ""}</small></div>
          <div className={`maia-her${m.pending ? " pending" : ""}${m.failed ? " failed" : ""}`}>
            <Orb size={28} busy={m.pending} label={m.pending ? "Waiting for Maia's answer" : undefined} />
            <div className="maia-said">
              <ChatText text={m.answer} />
              {m.work || m.deals.length ? (
                <div className="mrow">
                  {m.work ? <Row label={m.work.line}><ul className="maia-steps">{m.work.steps.map((s) => <li key={s}><Check aria-hidden="true" />{s}</li>)}</ul></Row> : null}
                  {m.deals.length ? (
                    <Row label={`${m.deals.length} business${m.deals.length === 1 ? "" : "es"} in this answer`}>
                      <div className="maia-links">{m.deals.map((d) => <Link key={d.id} className="maia-pill" href={d.href}><span>{d.name}</span></Link>)}</div>
                    </Row>
                  ) : null}
                </div>
              ) : null}
              {m.pending ? null : (
                <div className="maia-foot">
                  {m.failed ? <button type="button" className="maia-pill" onClick={() => again(m.text)}>Ask again</button> : null}
                  {m.link ? <Link className="maia-pill" href={m.link.href}>{m.link.label}</Link> : null}
                  <Feedback business="" agent="Maia" item={`Maia's answer to "${m.text.slice(0, 120)}": ${m.answer.slice(0, 150)}`}
                    about="Maia's answer" hint="What's off in her answer?" />
                </div>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Ask Maia on the Dashboard, chat first (Chen, 28 Dec): her message box is always there; the chat above it and the starters
 * under it open around it. It stays open or closed the way it was left.
 */
export function MaiaChat({ messages, user, starters }: { messages: ChatMessage[]; user: string; starters: Starter[] }) {
  const [open, setOpen] = useState(false);
  const latest = messages[messages.length - 1];
  const waiting = messages.some((m) => m.pending);
  const c = useBox(latest?.id);
  function show(to: boolean) {
    localStorage.setItem("maia-open", to ? "1" : "0");
    setOpen(to);
  }
  useEffect(() => {
    if (localStorage.getItem("maia-open") === "1" || window.location.hash === "#tell") setOpen(true);
  }, []);

  return (
    <section className={`card maia${open ? " open" : ""}${latest ? "" : " fresh"}`} id="tell" aria-label="Ask Maia">
      <div className="maia-in">
        <button type="button" className="maia-top" onClick={() => show(!open)} aria-expanded={open} aria-controls="maia-chat">
          <Orb size={40} busy={waiting} />
          <span className="maia-who">
            <span className="maia-name">Maia</span>
            <span className="maia-last">{waiting ? "Your question is in" : !open && latest ? `Last: ${latest.text}` : "The agents' manager"}</span>
          </span>
          <span className="maia-toggle">{open ? "Close" : "Open"}<ChevronDown aria-hidden="true" /></span>
        </button>
        <Grow open={open} id="maia-chat">
          {latest ? <Thread messages={messages} open={open} again={c.fill} /> : <div className="maia-hi"><Orb size={72} /><p>Hi {user}. Where should we start?</p></div>}
        </Grow>
        <Composer c={c} page="/" business={null} onSend={() => show(true)} />
        <Grow open={open}>
          {starters.length && !waiting ? <Starters list={starters} fill={c.fill} /> : null}
          <div className="maia-help"><Row label="What you can ask her"><ChatText text={HELP} /></Row></div>
        </Grow>
      </div>
    </section>
  );
}

/**
 * Maia in the corner of every page (Chen, 28 Dec): a round button that opens the same chat. She knows which page or business
 * he's looking at; the tag says so, and he can take it off. On a computer she stays open as he moves around.
 */
export function MaiaFloat({ messages, user, starters, page, about }: {
  messages: ChatMessage[]; user: string; starters: Starter[]; page: string; about: { id: string; name: string } | null;
}) {
  const [open, setOpen] = useState(false);
  const [away, setAway] = useState(false); // her box on the Dashboard is on screen already
  const [knows, setKnows] = useState(true);
  const [seen, setSeen] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const latest = messages[messages.length - 1];
  const waiting = messages.some((m) => m.pending);
  const answered = String(messages.filter((m) => !m.pending).at(-1)?.id ?? "");
  const c = useBox(latest?.id);
  const where = about ? about.name : page !== "/" ? `The ${PAGES[page] ?? "desk"} page` : null;

  const wide = () => window.matchMedia("(min-width: 821px)").matches;
  function show(to: boolean) {
    sessionStorage.setItem("maia-corner", to && wide() ? "1" : "0");
    setOpen(to);
    if (!to) requestAnimationFrame(() => button.current?.focus());
  }
  useEffect(() => {
    setSeen(localStorage.getItem("maia-seen"));
    if (sessionStorage.getItem("maia-corner") === "1" && wide()) setOpen(true);
  }, []);
  useEffect(() => {
    if (open && wide()) c.box.current?.focus({ preventScroll: true }); // on a phone the keyboard would hide the answer
  }, [open, c.box]);
  useEffect(() => {
    // Read here, or in her open box on the Dashboard.
    if (!answered || !(open || (away && localStorage.getItem("maia-open") === "1"))) return;
    localStorage.setItem("maia-seen", answered);
    setSeen(answered);
  }, [open, away, answered]);
  useEffect(() => {
    if (page !== "/") return;
    const look = () => {
      const r = document.getElementById("tell")?.getBoundingClientRect();
      setAway(Boolean(r && r.top < window.innerHeight - 80 && r.bottom > 80));
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => { window.removeEventListener("scroll", look); window.removeEventListener("resize", look); };
  }, [page]);

  // The Dashboard's own box keeps the page fresh there.
  const fresh = waiting && page !== "/" ? <RefreshWhile seconds={open ? 10 : 30} /> : null;
  if (!open || away) {
    const news = Boolean(seen !== null && answered && answered !== seen);
    return (
      <>
        {fresh}
        <button ref={button} type="button" className={`mfab noprint${away ? " away" : ""}`} onClick={() => show(true)} aria-label={news ? "Ask Maia. There's something new from her" : "Ask Maia"}>
          <Orb size={40} busy={waiting} /><b>{news ? "New from Maia" : "Ask Maia"}</b>{news ? <span className="mfab-new" /> : null}
        </button>
      </>
    );
  }
  return (
    <section className="mfloat noprint" role="dialog" aria-label="Maia" onKeyDown={(e) => { if (e.key === "Escape") show(false); }}>
      {fresh}
      <header className="mfloat-top">
        <Orb size={36} busy={waiting} />
        <span className="maia-who"><span className="maia-name">Maia</span><span className="maia-last">{waiting ? "Your question is in" : "The agents' manager"}</span></span>
        <button type="button" className="cal-x" onClick={() => show(false)} aria-label="Close Maia"><X size={18} aria-hidden="true" /></button>
      </header>
      {latest ? <Thread messages={messages} open again={c.fill} /> : (
        <div className="maia-hi"><Orb size={72} /><p>Hi {user}. {about ? "What would you like to know about this one?" : "Where should we start?"}</p></div>
      )}
      {starters.length && !waiting && !c.text && knows ? <Starters list={starters} fill={c.fill} /> : null}
      {where && knows ? (
        <p className="maia-where"><span>{about ? "Looking at " : ""}{where}</span><button type="button" onClick={() => setKnows(false)} aria-label={`Don't tell Maia about ${where}`}><X size={16} aria-hidden="true" /></button></p>
      ) : null}
      <Composer c={c} page={knows ? page : null} business={knows ? about?.id ?? null : null} />
    </section>
  );
}
