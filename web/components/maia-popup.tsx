"use client";

import { X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { answerWording } from "@/lib/wording-actions";
import type { WordingQuestion } from "@/lib/wording";
import { Orb } from "./orb";
import { SaveButton } from "./save-button";

const perthDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });

/**
 * Maia asks in a pop-up (Chen, 2 Jan 2027: "in pop up like in our other project"): the sentence as it is, with the words
 * crossed out, and Yes or No. Closing it is "ask me tomorrow", on this device. It waits while an email is open to send.
 */
export function MaiaPopup({ q, user }: { q: WordingQuestion; user: string }) {
  const box = useRef<HTMLDialogElement>(null);
  const [show, setShow] = useState(false);
  const busy = useSearchParams().has("compose");
  const note = `maia-later:${q.key}`;

  useEffect(() => {
    let later: string | null = null;
    try { later = localStorage.getItem(note); } catch { /* a private window: ask now */ }
    setShow(!busy && later !== perthDay());
  }, [note, busy]);
  useEffect(() => { if (show) box.current?.showModal(); }, [show]);

  function tomorrow() {
    try { localStorage.setItem(note, perthDay()); } catch { /* it just asks again next time */ }
    setShow(false);
  }

  if (!show) return null;
  const many = q.emails.length > 1;
  const tom = user === "Tom";
  return (
    <dialog ref={box} className="mq" aria-labelledby="mq-title" onClose={tomorrow} onClick={(e) => { if (e.target === box.current) box.current?.close(); }}>
      <div className="mq-in">
        <header>
          <Orb size={40} />
          <span>Maia has a question</span>
          <button type="button" className="iconbtn" aria-label="Ask me tomorrow" onClick={() => box.current?.close()}><X aria-hidden="true" /></button>
        </header>
        <h2 id="mq-title">Leave out &ldquo;{q.words}&rdquo;?</h2>
        <p>{tom ? "You" : "Tom"} took it out of {q.times} emails. {many ? "These still ask for it" : "This one still asks for it"}:</p>
        <ul>
          {q.emails.map((e) => (
            <li key={e.key}>
              <b>{e.name}</b>{e.alone ? <span className="mq-alone">Goes by itself</span> : null}
              <span className="mq-line">{e.before}{/^\s/.test(e.cut) ? " " : ""}<del>{e.cut.trim()}</del>{e.after}</span>
            </li>
          ))}
        </ul>
        <footer>
          <form action={answerWording}><input type="hidden" name="key" value={q.key} /><input type="hidden" name="answer" value="yes" /><SaveButton>Yes, leave it out</SaveButton></form>
          <form action={answerWording}><input type="hidden" name="key" value={q.key} /><input type="hidden" name="answer" value="no" /><SaveButton className="btn">No, keep it</SaveButton></form>
          <button type="button" className="plain" onClick={() => box.current?.close()}>Ask me tomorrow</button>
        </footer>
      </div>
    </dialog>
  );
}
