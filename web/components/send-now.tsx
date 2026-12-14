"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { approveProposal, declineProposal, proposalToSend } from "@/lib/actions";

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
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!id) { setP(null); return; }
    let live = true;
    void proposalToSend(id).then((found) => { if (live) { setP(found); setBody(found?.body ?? ""); } });
    return () => { live = false; };
  }, [id]);

  function close() {
    const next = new URLSearchParams(params.toString());
    next.delete("compose");
    router.replace(`${path}${next.size ? `?${next}` : ""}${window.location.hash}`, { scroll: false });
  }

  if (!id || !p) return null;
  const blank = /\[[^\]]*\]/.test(body);
  const backTo = `${path}${window.location.hash || "#todo"}`;
  return createPortal(
    <div className="sn-veil" role="dialog" aria-modal="true" aria-labelledby="sn-title" onClick={close}>
      <div className="sn" onClick={(e) => e.stopPropagation()}>
        <span className="sn-plane" aria-hidden="true">✉️</span>
        <h2 id="sn-title">{p.question}</h2>
        <p className="lsub">{p.name} · to {p.to} · {p.subject}</p>
        <form action={approveProposal} onSubmit={() => setSending(true)}>
          <input type="hidden" name="id" value={p.business_id} />
          <input type="hidden" name="draft" value={p.id} />
          <input type="hidden" name="back" value={backTo} />
          <textarea className="input sn-body" name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={12} aria-label="The email" />
          {blank ? <p className="note warn">Fill in the part in [brackets] before sending.</p> : null}
          <div className="sn-buttons">
            <button type="submit" className="btn sn-send" disabled={blank || sending}>{sending ? "Sending..." : "Send now"}</button>
            <button type="button" className="btn ghost" onClick={close}>Not now</button>
            <button type="submit" formAction={declineProposal} className="sn-drop" formNoValidate>Don&apos;t send</button>
          </div>
          <span className="lsub">It goes from your Gmail, in the same thread. Your changes teach the agent how you write.</span>
        </form>
      </div>
    </div>,
    document.body,
  );
}
