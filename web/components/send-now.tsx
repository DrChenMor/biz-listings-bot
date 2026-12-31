"use client";

import { Paperclip } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { approveProposal, declineProposal, passOnProposal, proposalToSend } from "@/lib/actions";

type Proposal = NonNullable<Awaited<ReturnType<typeof proposalToSend>>>;

/**
 * After Tom decides, the email that goes with it opens here, written from his template: he reads it, changes anything,
 * and sends it at once. Not now keeps it on his list under Emails to approve; Don't send drops it.
 */
export function SendNow() {
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const id = Number(params.get("compose"));
  const [p, setP] = useState<Proposal | null>(null);
  const [body, setBody] = useState("");
  const [to, setTo] = useState("");
  const [sending, setSending] = useState(false);
  const stale = params.get("stale");

  useEffect(() => {
    if (!id) { setP(null); return; }
    let live = true;
    setSending(false); // the window stays open when one email leads to the next (a no that turned into a pass)
    void proposalToSend(id).then((found) => { if (live) { setP(found); setBody(found?.body ?? ""); setTo(found?.to ?? ""); } });
    return () => { live = false; };
  }, [id, stale]);

  function close() {
    const next = new URLSearchParams(params.toString());
    next.delete("compose");
    next.delete("unsent");
    next.delete("stale");
    router.replace(`${path}${next.size ? `?${next}` : ""}${window.location.hash}`, { scroll: false });
  }

  if (!id || !p) return null;
  const blank = /\[[^\]]*\]/.test(body);
  const noTo = !/@/.test(to);
  const backTo = `${path}${window.location.hash || "#todo"}`;
  return createPortal(
    <div className="sn-veil" role="dialog" aria-modal="true" aria-labelledby="sn-title" onClick={close}>
      <div className="sn" onClick={(e) => e.stopPropagation()}>
        <span className="sn-plane" aria-hidden="true">✉️</span>
        <h2 id="sn-title">{p.question}</h2>
        <p className="lsub">{p.name} · {p.subject}</p>
        <form action={approveProposal} onSubmit={() => setSending(true)}>
          <input type="hidden" name="id" value={p.business_id} />
          <input type="hidden" name="draft" value={p.id} />
          <input type="hidden" name="back" value={backTo} />
          <label className="sn-to">
            <span>To</span>
            <input className="input" name="to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="broker@example.com" aria-label="Send to" />
          </label>
          {p.file ? <p className="sn-file"><Paperclip aria-hidden="true" />{p.file}</p> : null}
          {params.get("unsent") ? <p className="note warn" role="alert">It didn&apos;t go, so nothing reached the broker. Try again in a minute. If it keeps happening, reconnect Google on the Sources page.</p> : null}
          {stale ? <p className="note warn" role="alert">It hasn&apos;t gone: a time in it had already passed. Check the times, then send.</p> : null}
          {noTo ? <p className="note warn">I don&apos;t have the broker&apos;s email for this deal yet. Type it once: it&apos;s saved to the deal&apos;s contacts.</p> : null}
          <textarea className="input sn-body" name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={12} aria-label="The email" />
          {blank ? <p className="note warn">Fill in the part in [brackets] before sending.</p> : null}
          <div className="sn-buttons">
            <button type="submit" className="btn sn-send" disabled={blank || noTo || sending}>{sending ? "Sending..." : "Send now"}</button>
            <button type="button" className="btn ghost" onClick={close}>Not now</button>
            <span className="sn-no">
              <button type="submit" formAction={declineProposal} className="sn-drop" formNoValidate>Don&apos;t send</button>
              {p.canPass ? <button type="submit" formAction={passOnProposal} className="btn passbtn" formNoValidate>Pass on the business</button> : null}
            </span>
          </div>
          <span className="lsub">It goes from your Gmail, in the same thread, with your Gmail signature added. Your changes teach the agent how you write.</span>
        </form>
      </div>
    </div>,
    document.body,
  );
}
