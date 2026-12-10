import { archiveBusiness, askOnDeal, cancelDraft, closeWaiting, draftFollowUp, pressButton, requestSigning, retryDraft, setStage } from "@/lib/actions";
import { RefreshWhile } from "./refresh-while";
import { type Business, link, when } from "@/lib/db";
import { compose } from "@/lib/drafts";
import { draftLink, followUpLink } from "@/lib/mail";
import { draftProblem } from "@/lib/templates";
import { headline, type Waiting } from "@/lib/waiting";
import { Preview, Problem, templateName } from "./deal-buttons";

/** Done or Skip: remembered, so the item doesn't come back. */
function Close({ id, w, back, label = "Done", decision = "done" }: { id: string; w: Waiting; back: string; label?: string; decision?: "done" | "skipped" }) {
  return (
    <form action={closeWaiting}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="key" value={w.key} />
      <input type="hidden" name="title" value={headline(w)} /><input type="hidden" name="decision" value={decision} /><input type="hidden" name="back" value={back} />
      <button type="submit" className="plain dark">{label}</button>
    </form>
  );
}

const thread = (name: string, id: string | null) => (id ? followUpLink(name, [], id) : null);

const LINK_WORDS: Record<string, string> = { nda: "Open the confidentiality form", booking: "Book a call", documents: "Open the documents" };
const SIGN_STATES: Record<string, string> = {
  queued: "The agent will complete the form in a minute or two.", working: "The agent is completing the form now.",
  done: "The agent completed the form.", stopped: "The agent stopped:",
};

/**
 * The Actions box: everything on this deal that's waiting for Tom, each with what to do about it. Worked out from the
 * emails, drafts, stage and dates, plus anything Tom or Chen added. Later, agents put their proposals here too, and
 * nothing they propose happens until someone presses its button.
 */
export async function ActionsBox({ business, name, items }: { business: Business; name: string; items: Waiting[] }) {
  const id = business.id;
  const back = `${link(id)}#actions`;
  const follow = items.find((w) => w.kind === "follow");
  const followPreview = follow?.kind === "follow" && follow.next.kind === "follow_up" ? await compose(id, follow.next.template) : null;
  const followProblem = followPreview ? draftProblem(followPreview) : null;

  return (
    <section className="card" id="actions">
      <h2>Waiting for Tom {items.length ? <span className="lsub inline">{items.length}</span> : null}</h2>
      {items.length ? null : <p className="lsub">Nothing waiting on this deal. Replies, documents, follow-ups and drafts left in Gmail show up here.</p>}
      {items.map((w) => (
        <div className="item waititem" key={w.key}>
          <span className="ltitle">{headline(w)}</span>
          {w.kind === "docs" ? <span className="lsub">{w.files.join(", ")} · {when(w.at)}. Saved in the Drive folder.</span> : null}
          {w.kind === "reply" ? <span className="lsub">{when(w.at)}. Goes by itself once Tom answers.</span> : null}
          {w.kind === "ask" ? <span className="lsub">{w.by === "Agent" ? "From the agent" : `Added by ${w.by}`} {when(w.at)}{w.detail ? ` · ${w.detail}` : ""}</span> : null}
          {w.kind === "ask" && w.payload?.sign ? (
            <span className={`signstate ${w.payload.sign.state}`} role="status">
              {w.payload.sign.state === "queued" || w.payload.sign.state === "working" ? <RefreshWhile seconds={15} /> : null}
              {SIGN_STATES[w.payload.sign.state]}{w.payload.sign.note && w.payload.sign.state !== "queued" ? ` ${w.payload.sign.note}` : ""}
            </span>
          ) : null}
          {w.kind === "draft" && !w.failed ? <span className="lsub">{templateName(w.template)}. Send it from Gmail, or delete it there if it's not needed.</span> : null}
          {w.kind === "follow" && followPreview ? <Preview c={followPreview} /> : null}
          {w.kind === "follow" && followProblem ? <Problem text={followProblem} business={business} /> : null}
          <div className="actions">
            {w.kind === "docs" ? (
              <form action={setStage}>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="stage" value="Documents in" /><input type="hidden" name="back" value={back} />
                <button type="submit" className="btn primary">Move to Documents in</button>
              </form>
            ) : null}
            {(w.kind === "docs" || w.kind === "reply") && thread(name, w.thread) ? <a className="qbtn" href={thread(name, w.thread)!} target="_blank" rel="noreferrer">Open in Gmail</a> : null}
            {w.kind === "meeting" ? (
              <form action={pressButton}>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="stage" value="First meet" /><input type="hidden" name="back" value={back} />
                <button type="submit" className="btn primary">Continue: draft the questions email</button>
              </form>
            ) : null}
            {w.kind === "follow" && w.next.kind === "follow_up" ? (
              <form action={draftFollowUp}>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="template" value={w.next.template} /><input type="hidden" name="back" value={back} />
                <button type="submit" className="btn primary" disabled={Boolean(followProblem)}>Draft {templateName(w.next.template).toLowerCase()}</button>
              </form>
            ) : null}
            {w.kind === "follow" && w.next.kind === "archive" ? (
              <form action={archiveBusiness}>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="move_folder" value="on" />
                <button type="submit" className="btn">Archive (folder to Passed)</button>
              </form>
            ) : null}
            {w.kind === "draft" && w.message && !w.failed ? <a className="qbtn" href={draftLink(w.message)} target="_blank" rel="noreferrer">Open the draft</a> : null}
            {w.kind === "draft" && w.failed ? (
              <>
                <form action={retryDraft}><input type="hidden" name="draft" value={w.draft} /><button type="submit" className="btn">Try again</button></form>
                <form action={cancelDraft}><input type="hidden" name="draft" value={w.draft} /><button type="submit" className="plain danger">Take back</button></form>
              </>
            ) : null}
            {w.kind === "ask" ? w.payload?.links?.map((l) => (
              <a key={l.url} className={l.purpose === "nda" ? "btn primary" : "qbtn"} href={l.url} target="_blank" rel="noreferrer">{LINK_WORDS[l.purpose] ?? l.label}</a>
            )) : null}
            {w.kind === "ask" && w.payload?.nda_url && (!w.payload.sign || w.payload.sign.state === "stopped") ? (
              <form action={requestSigning}>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value={w.action} /><input type="hidden" name="back" value={back} />
                <button type="submit" className="btn" title="The agent opens the form, checks the agreement is a plain confidentiality agreement, fills it in with your details and submits it. It stops and tells you why if anything is unusual.">
                  {w.payload.sign?.state === "stopped" ? "Let the agent try again" : "Let the agent sign it"}
                </button>
              </form>
            ) : null}
            {w.kind === "reply" || w.kind === "ask" ? <Close id={id} w={w} back={back} /> : null}
            <Close id={id} w={w} back={back} label={w.kind === "ask" ? "Remove" : "Skip"} decision="skipped" />
          </div>
        </div>
      ))}
      <form action={askOnDeal} className="actions" style={{ marginTop: 10 }}>
        <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
        <input className="input" name="text" maxLength={300} placeholder="Add something to do, e.g. ask the broker for the lease" aria-label="Add something to do on this deal" style={{ flex: "1 1 240px" }} />
        <button type="submit" className="btn">Add</button>
      </form>
    </section>
  );
}
