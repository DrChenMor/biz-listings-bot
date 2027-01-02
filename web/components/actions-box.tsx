import Link from "next/link";
import { agentsHave } from "@/lib/deal-cards";
import { onTheCard } from "@/lib/move-buttons";
import type { DealMove } from "@/lib/next-move-load";
import { MEET_SAYS, MoveTag, NextMove, PassButton } from "./next-move";
import { planTask,
  approveProposal, archiveBusiness, cancelDraft, closeWaiting, decideDeal, declineProposal, draftFollowUp, giveToAgents, pressButton, requestSigning, retryDraft, setStage,
} from "@/lib/actions";
import { RefreshWhile } from "./refresh-while";
import { type Business, db, link, PASSED, when } from "@/lib/db";
import type { Composed } from "@/lib/drafts";
import { draftLink, followUpLink } from "@/lib/mail";
import { headline, type Waiting } from "@/lib/waiting";
import { AddTaskFold } from "./add-task";
import { Preview, Problem, templateName } from "./deal-buttons";
import { Happened } from "./happened";
import { Later } from "./later";
import { NdaDrop } from "./nda-drop";
import { ProposalForm } from "./proposal-form";
import { TodoBoard } from "./todo-board";
import { todoItems } from "./todo-items";

/** Done or Skip: remembered, so the item doesn't come back. */
function Close({ id, w, back, label = "Done", decision = "done", next = false }: {
  id: string; w: Waiting; back: string; label?: string; decision?: "done" | "skipped"; next?: boolean;
}) {
  return (
    <form action={closeWaiting}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="key" value={w.key} />
      <input type="hidden" name="title" value={headline(w)} /><input type="hidden" name="decision" value={decision} /><input type="hidden" name="back" value={back} />
      {next ? <input type="hidden" name="agent_next" value="yes" /> : null}
      <button type="submit" className={next ? "btn" : "plain dark"}>{label}</button>
    </form>
  );
}

const thread = (name: string, id: string | null) => (id ? followUpLink(name, [], id) : null);

const LINK_WORDS: Record<string, string> = { form: "Open the listing's form", nda: "Open the confidentiality form", booking: "Book a call", documents: "Open the documents" };
const SIGN_STATES: Record<string, string> = {
  queued: "The agent will complete the form in a minute or two.", working: "The agent is completing the form now.",
  done: "The agent completed the form.", stopped: "The agent stopped:",
};
// Agent items where Tom's "I've done it" lets the agent write the next email straight away.
const NEXT_AFTER_DONE = new Set(["nda"]);
/** The done button's words, where "Done" says too little. */
const DONE_WORDS: Record<string, string> = { send_form: "I've sent it", calendar_add: "Add it to my calendar", read_send: "Yes, send it", not_available: "Pass and email the broker" };

/**
 * One thing waiting for Tom, with what to do about it: on the deal's Waiting box, and on Today's To do list (deal named).
 * When the agent proposes an email, it asks first and sends only on Tom's yes.
 */
export function WaitingRow({ id, name, w, back, deal = false, business, followPreview, followProblem, inCard = false }: {
  id: string; name: string; w: Waiting; back: string; deal?: boolean;
  business?: Business; followPreview?: Composed | null; followProblem?: string | null;
  /** Inside a To do card, which already shows the title, the tick and Not needed. */
  inCard?: boolean;
}) {
  const agentKind = w.kind === "ask" ? w.payload && "kind" in w.payload ? String((w.payload as { kind?: string }).kind ?? "") : "" : "";
  return (
    <div className={inCard ? "waititem incard" : `item waititem${w.kind === "proposal" || w.kind === "ask" ? " tomove" : ""}`}>
      {deal && !inCard ? <Link href={`${link(id)}#actions`} className="lsub dealname">{name}</Link> : null}
      {inCard ? null : <span className="ltitle">{headline(w)}</span>}
      {w.kind === "proposal" ? <span className="lsub">The agent wrote this reply to {w.to}. It goes from your Gmail when you say yes.</span> : null}
      {w.kind === "docs" ? <span className="lsub">{w.files.join(", ")} · {when(w.at)}. Saved in the Drive folder.</span> : null}
      {w.kind === "reply" ? <span className="lsub">{when(w.at)}. Goes by itself once Tom answers.</span> : null}
      {w.kind === "ask" && !inCard ? <span className="lsub">{w.by === "Agent" ? "From the agent" : `Added by ${w.by}`} {when(w.at)}{w.detail ? ` · ${w.detail}` : ""}</span> : null}
      {w.kind === "ask" && w.payload?.sign ? (
        <span className={`signstate ${w.payload.sign.state}`} role="status">
          {w.payload.sign.state === "queued" || w.payload.sign.state === "working" ? <RefreshWhile seconds={15} /> : null}
          {SIGN_STATES[w.payload.sign.state]}{w.payload.sign.note && w.payload.sign.state !== "queued" ? ` ${w.payload.sign.note}` : ""}
        </span>
      ) : null}
      {w.kind === "ask" && (agentKind === "send_form" || agentKind === "read_send") && w.payload?.message ? (
        <label className="pastebox">
          <span className="lsub">{agentKind === "read_send" ? `The exact words the Sender will send (${w.payload.message.length} characters)` : `The message (${w.payload.message.length} characters): copy it into the form`}</span>
          <textarea className="input" readOnly rows={7} defaultValue={w.payload.message} />
        </label>
      ) : null}
      {w.kind === "draft" && !w.failed ? <span className="lsub">{templateName(w.template)}. Send it from Gmail, or delete it there if it&apos;s not needed.</span> : null}
      {w.kind === "follow" && followPreview ? <Preview c={followPreview} /> : null}
      {w.kind === "follow" && followProblem && business ? <Problem text={followProblem} business={business} /> : null}
      {w.kind === "ask" && agentKind === "nda" && w.payload?.sign?.state !== "queued" && w.payload?.sign?.state !== "working" ? (
        w.payload?.nda_url ? (
          <>
            <span className="lsub">Once it&apos;s signed, I tell the broker and ask for the documents.</span>
            <details className="plan"><summary className="plain dark">Signed a copy instead? Drop it here</summary><NdaDrop business={id} action={w.action} small /></details>
          </>
        ) : <NdaDrop business={id} action={w.action} />
      ) : null}
      {w.kind === "ask" && agentKind === "decide" ? (
        <form action={decideDeal} className="decide">
          <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value={w.action} /><input type="hidden" name="back" value={back} />
          <input className="input" name="note" maxLength={300} placeholder="Anything to add? The agent learns from it (optional)" aria-label="Why" />
          {w.payload?.after_meeting ? null : <p className="nx-why">{MEET_SAYS}</p>}
          <span className="decide-buttons">
            {(w.payload?.after_meeting
              ? [["bundle", "Build the deal bundle"], ["more", "Ask for more first"], ["pass", "Pass and email the broker"]] as const
              : [["meet", "Yes, let's meet"], ["more", "Ask for more first"], ["pass", "Pass and email the broker"]] as const).map(([value, label]) => (
              <button key={value} type="submit" name="choice" value={value}
                className={`btn decide-${value === "bundle" ? "meet" : value}${(w.payload?.recommend === "more_info" ? "more" : w.payload?.recommend) === value ? " suggested" : ""}`}>
                {label}
              </button>
            ))}
          </span>
        </form>
      ) : w.kind === "proposal" ? (
        <ProposalForm draft={w.draft} business={id} body={w.body} back={back} since={w.at} canPass={w.template !== "pass" && w.template !== "gone"} approve={approveProposal} decline={declineProposal} />
      ) : (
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
          {w.kind === "ask" && w.payload?.gmail_id ? <Link className="qbtn" href={`/mail/${w.payload.gmail_id}`}>Open the email</Link> : null}
          {w.kind === "reply" ? <Link className="qbtn" href={`/mail/${w.key.slice(6)}`}>Open the email</Link> : null}
          {w.kind === "ask" && w.title.startsWith("Documents read") ? <Link className="btn primary" href={`${link(id)}#documents`}>Open the summary</Link> : null}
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
          {w.kind === "ask" && w.payload?.own ? (
            <form action={giveToAgents}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value={w.action} /><input type="hidden" name="back" value={back} />
              <button type="submit" className="qbtn">Let the agents do it</button>
            </form>
          ) : null}
          {inCard ? null : (
            <>
              {w.kind === "ask" && NEXT_AFTER_DONE.has(agentKind) ? <Close id={id} w={w} back={back} label="I've done it" next /> : null}
              {w.kind === "reply" || (w.kind === "ask" && !NEXT_AFTER_DONE.has(agentKind)) ? <Close id={id} w={w} back={back} label={DONE_WORDS[agentKind]} /> : null}
              <Close id={id} w={w} back={back} label={w.kind === "ask" ? "Remove" : "Skip"} decision="skipped" />
              {w.kind === "ask" ? (
                <details className="plan">
                  <summary className="plain dark">Plan for a day</summary>
                  <form action={planTask} className="planform">
                    <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value={w.action} /><input type="hidden" name="back" value={back} />
                    <input className="input" type="date" name="day" aria-label="The day to do it" defaultValue={w.payload?.due_on ?? ""} required />
                    <button type="submit" className="btn primary">Plan it</button>
                  </form>
                </details>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The top of the business page: whose move it is, the one question with its buttons, any task cards on this deal, and a
 * line to add a task, for him or for the agents. When a task card already asks the question, the card is the question.
 */
export async function ActionsBox({ business, name, items, deal, stage, email, review }: {
  business: Business; name: string; items: Waiting[]; deal: DealMove | null; stage: string; email: string | null; review: string | null;
}) {
  const id = business.id;
  const back = `${link(id)}#actions`;
  const cards = await todoItems(items.map((w) => ({ id, name, w })), { back, withDeal: false, business });
  const deciding = items.some((w) => w.kind === "ask" && w.payload?.kind === "decide");
  const now = Date.now();
  const theirs = cards.every((c) => agentsHave(c.meta.holder, c.ref.at, now));
  const ask = deal && !onTheCard(deal.move, items.length, deciding) ? deal : null;
  return (
    <section className="card nx-card" id="actions">
      <h2 className="nx-head">{ask ? "Next move" : items.length ? "Next move" : stage === PASSED ? "Passed" : "Nothing for you right now"}
        {ask ? <MoveTag move={ask.move} /> : items.length ? theirs ? <span className="nx-tag wait">Agents on it</span> : <span className="nx-tag you">Your move</span> : null}</h2>
      {ask ? <NextMove deal={ask} email={email} review={ask.move.state === "review" || ask.move.state === "after_meeting" ? review : null} /> : null}
      {items.length ? <TodoBoard items={cards} showFilters={false} empty="All done here." /> : null}
      {!ask && stage !== PASSED && !deciding && !items.some((w) => w.kind === "proposal") ? <PassButton id={id} back={back} /> : null}
      {!ask && !items.length ? <p className="nx-why">{stage === PASSED ? <>You passed on this one. To bring it back, <a href="#stage">change its stage</a>.</> : `It's at ${stage}. Replies, documents and the agents' questions show up here.`}</p> : null}
      <div className="dc-acts">
        {stage !== PASSED ? <>
          <Happened id={id} task={ask && !items.length ? { key: `move:${ask.move.state}`, title: ask.move.text } : null} label="Add an update" />
          {ask && !items.length && ask.move.whose === "tom" && !ask.move.until ? <Later task={{ id, key: `move:${ask.move.state}`, title: ask.move.text }} />
            : <Later task={{ id, key: "check", title: `Check on ${name}`.slice(0, 200) }} label="Remind me" />}
        </> : null}
        <AddTaskFold id={id} back={back} />
      </div>
    </section>
  );
}
