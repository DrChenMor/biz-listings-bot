import Link from "next/link";
import { addContact, cancelDraft, draftFollowUp, pressButton, retryDraft, setMeeting } from "@/lib/actions";
import { AGENT_SITES, type Business, link, type Tracking, when } from "@/lib/db";
import { compose, type Composed, draftsFor } from "@/lib/drafts";
import { draftLink } from "@/lib/mail";
import { buttonFor, type FollowUp } from "@/lib/steps";
import { DEFAULT_TEMPLATES, draftProblem } from "@/lib/templates";

const STATUS: Record<string, string> = {
  queued: "On its way to Gmail drafts (within 5 minutes)",
  in_gmail: "In Gmail drafts, waiting for Tom",
  failed: "Gmail refused it",
  sent: "Sent",
  not_sent: "Not sent",
  cancelled: "Taken back",
};

const templateName = (key: string) => DEFAULT_TEMPLATES[key]?.name ?? key;

/** What the draft will say, before the button is pressed. */
function Preview({ c }: { c: Composed }) {
  return (
    <details className="mail">
      <summary>
        <span className="ltitle">To {c.to.join(", ") || "nobody yet"}</span>
        <span className="lsub">{c.subject}{c.thread_id ? " · a reply in their last email thread" : " · a new email"}</span>
      </summary>
      <div className="writing">{c.body}</div>
      {c.blanks.length ? <p className="lsub">Fill in {c.blanks.join(", ")} in Gmail before sending.</p> : null}
    </details>
  );
}

function Problem({ text, business }: { text: string; business: Business }) {
  const listed = business.email?.split(/[;,\s]+/).find((e) => e.includes("@"));
  return (
    <div className="note warn">{text}{" "}
      {text.includes("Templates") ? <Link href="/templates">Open Templates</Link> : null}
      {text.includes("Contacts") && AGENT_SITES.includes(business.site) ? " Or ask the agent to send the listing's enquiry form, further down." : null}
      {text.includes("Contacts") && listed ? (
        <form action={addContact} className="actions" style={{ marginTop: 6 }}>
          <input type="hidden" name="id" value={business.id} /><input type="hidden" name="email" value={listed} />
          <input type="hidden" name="role" value={business.route === "Via broker" ? "Broker" : "Seller"} />
          <button type="submit" className="btn">Add {listed} from the listing</button>
        </form>
      ) : null}
    </div>
  );
}

/**
 * The business's next move: the stage's button (which drafts its email into Tom's Gmail and moves the business on),
 * a follow-up when one is due, the meeting date, and every draft with what happened to it.
 */
export async function DealButtonsCard({ business, tracking, followUp }: { business: Business; tracking: Tracking; followUp: FollowUp | null }) {
  const button = buttonFor(tracking.stage);
  const [drafts, preview, followPreview] = await Promise.all([
    draftsFor(business.id),
    button?.template ? compose(business.id, button.template) : null,
    followUp?.kind === "follow_up" ? compose(business.id, followUp.template) : null,
  ]);
  const problem = preview ? draftProblem(preview) : null;
  const followProblem = followPreview ? draftProblem(followPreview) : null;

  return (
    <section className="card"><h2>Next move</h2>
      {button ? (
        <>
          <p className="lsub">{button.template
            ? `${button.label} drafts the ${templateName(button.template)} email in Tom's Gmail and moves this to ${button.to}. Nothing is sent until Tom presses Send in Gmail.`
            : `${button.label} moves this to ${button.to}. Fill in the Deal bundle worksheet and take it to Natasha.`}</p>
          {preview ? <Preview c={preview} /> : null}
          {problem ? <Problem text={problem} business={business} /> : null}
          <form action={pressButton} className="actions">
            <input type="hidden" name="id" value={business.id} /><input type="hidden" name="stage" value={tracking.stage} />
            <button type="submit" className="btn primary" disabled={Boolean(problem)}>{button.label}</button>
            {button.template ? null : <Link className="btn" href={`${link(business.id)}/sheet/bundle`}>Deal bundle worksheet</Link>}
          </form>
        </>
      ) : <p className="lsub">No button at {tracking.stage}: use the stage menu below.</p>}

      {followUp?.kind === "follow_up" ? (
        <div className="stack" style={{ marginTop: 12 }}>
          <p className="ltitle">{templateName(followUp.template)} is due: {followUp.days} days since the approach, and no reply.</p>
          {followPreview ? <Preview c={followPreview} /> : null}
          {followProblem ? <Problem text={followProblem} business={business} /> : null}
          <form action={draftFollowUp}>
            <input type="hidden" name="id" value={business.id} /><input type="hidden" name="template" value={followUp.template} />
            <button type="submit" className="btn" disabled={Boolean(followProblem)}>Draft {templateName(followUp.template).toLowerCase()}</button>
          </form>
        </div>
      ) : null}
      {followUp?.kind === "archive" ? (
        <p className="note warn" style={{ marginTop: 12 }}>Three follow-ups and no reply in {followUp.days} days. Archive it? (The Archive button is below.)</p>
      ) : null}

      {tracking.stage === "First meet" ? (
        <form action={setMeeting} className="actions" style={{ marginTop: 12 }}>
          <input type="hidden" name="id" value={business.id} />
          <label className="field">Meeting on<input className="input" type="date" name="meeting_on" defaultValue={tracking.meeting_on ?? ""} /></label>
          <button type="submit" className="btn">Save</button>
        </form>
      ) : null}

      {drafts.length ? (
        <div style={{ marginTop: 12 }}>
          <p className="lsub">Drafts</p>
          {drafts.map((d) => (
            <div className="item" key={d.id}>
              <span className="ltitle">{templateName(d.template)}: {d.subject}</span>
              <span className="lsub">
                {d.status === "queued" && Date.now() - Date.parse(d.made_at) > 15 * 60 * 1000
                  ? <>Still waiting after 15 minutes: the Gmail script may need its update (<Link href="/sources#email-copier">Sources</Link>)</>
                  : STATUS[d.status] ?? d.status}
                {d.status === "sent" ? (d.outcome === "as_is" ? ", as it was" : `, with edits (${Math.round((d.similarity ?? 0) * 100)}% kept)`) : null}
                {d.replied_at ? `, and they replied ${when(d.replied_at)}` : null}
                {" · "}{when(d.made_at)} by {d.made_by}
                {d.status === "in_gmail" && d.gmail_message_id ? <> · <a href={draftLink(d.gmail_message_id)} target="_blank" rel="noreferrer">Open in Gmail</a></> : null}
              </span>
              {d.error ? <span className="lsub">Gmail said: {d.error}</span> : null}
              {d.status === "failed" || d.status === "queued" ? (
                <span className="actions">
                  {d.status === "failed" ? <form action={retryDraft}><input type="hidden" name="draft" value={d.id} /><button type="submit" className="plain">Try again</button></form> : null}
                  <form action={cancelDraft}><input type="hidden" name="draft" value={d.id} /><button type="submit" className="plain danger">Take back</button></form>
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
