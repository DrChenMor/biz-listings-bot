import { db } from "./db";
import { canSendMail, MaybeSent, sendMail } from "./google";
import { logEvent } from "./log";
import { tomsSignature, withSignature } from "./signature";

/**
 * Tom said yes: send the reply now, from his Gmail, instead of waiting for the Apps Script's next round. The draft is
 * claimed first (queued -> sending), so it can only go once: if the Apps Script claimed it, it's the script's to send.
 * If the connection drops halfway it may have gone, so it's never sent again by itself. When the website can't send
 * (Google not reconnected for Gmail yet, or Gmail refused), the draft goes back in the queue and the Apps Script sends it
 * within 5 minutes. Returns whether it went now.
 */
export async function sendApproved(draftId: number, who: string): Promise<boolean> {
  if (!(await canSendMail())) return false;
  const { data: claimed } = await db().from("drafts").update({ status: "sending", claimed_at: new Date().toISOString() })
    .eq("id", draftId).eq("status", "queued").eq("send", true).select("id, business_id, recipients, subject, body, thread_id");
  const d = claimed?.[0];
  if (!d) return false;
  let sent: { id: string; threadId: string };
  try {
    sent = await sendMail({ to: d.recipients ?? [], subject: d.subject, body: withSignature(d.body ?? "", await tomsSignature().catch(() => null)), threadId: d.thread_id });
  } catch (e) {
    if (e instanceof MaybeSent) {
      // It may have gone, so nobody sends it again by itself: Tom looks first.
      await db().from("drafts").update({ status: "failed", error: "The connection dropped while sending. Look in Gmail's Sent folder before you send it again." }).eq("id", d.id).eq("status", "sending");
      await logEvent("problem", "The connection dropped while sending an approved email: it may have gone", (e as Error).message, who, `/b/${d.business_id}`);
      return false;
    }
    await db().from("drafts").update({ status: "queued", claimed_at: null }).eq("id", d.id).eq("status", "sending");
    await logEvent("problem", "Couldn't send Tom's approved reply at once; the email copier sends it within 5 minutes", (e as Error).message, who, `/b/${d.business_id}`);
    return false;
  }
  // It has gone. Whatever fails from here on, it never goes back in the queue.
  const { error } = await db().from("drafts").update({ status: "sent", sent_at: new Date().toISOString(), outcome: "as_is", similarity: 1,
    gmail_message_id: sent.id, thread_id: d.thread_id ?? sent.threadId }).eq("id", d.id);
  if (error) await logEvent("problem", "An approved email went, but the desk couldn't mark it sent", error.message, who, `/b/${d.business_id}`).catch(() => null);
  await db().from("activity").insert({ business_id: d.business_id, who, text: `Sent the reply Tom approved: ${d.subject}`.slice(0, 300) });
  return true;
}
