/**
 * Businesses that need a follow-up: approached, no reply since Tom's last email, and the next follow-up's day has
 * come (5, 12 and 20 days after the approach; after the third, Archive is suggested). The rule is in steps.ts; this
 * gathers the dates from Tom's own emails (the email copier), the drafts and the "Followed up" dates.
 */
import { AGENT_SITES, db, link, nameOf, today } from "./db";
import { followUpLink, perthDay } from "./mail";
import { FOLLOW_UP_DAYS, followUpDue, type FollowUp } from "./steps";
import { NOT_SENT_AFTER_DAYS } from "./outcomes";

export { FOLLOW_UP_DAYS };

export type Due = {
  id: string; name: string; days: number; last: string; page: string; follow: string | null; next: FollowUp; canDraft: boolean;
};

export async function followUpsDue(): Promise<Due[]> {
  const { data: tracked, error } = await db().from("tracking")
    .select("business_id, display_name, approached_on, followed_up_on, status_note_at, status_note_by, archived_at, businesses(name, status, site, url, kind, on_sheet)")
    .eq("stage", "Approached").is("archived_at", null);
  if (error) throw new Error(error.message);
  const ids = (tracked ?? []).map((t) => t.business_id);
  if (!ids.length) return [];
  const [{ data: contacts }, { data: mail }, { data: drafts }, { data: enquiries }] = await Promise.all([
    db().from("contacts").select("business_id, email, name").in("business_id", ids).not("email", "is", null),
    db().from("mail").select("business_id, thread_id, sent_at, incoming").in("business_id", ids).order("sent_at", { ascending: false }).limit(2000),
    db().from("drafts").select("business_id, template, status, in_gmail_at").in("business_id", ids).in("status", ["queued", "in_gmail", "failed", "sent"]),
    db().from("enquiries").select("business_id, status").in("business_id", ids),
  ]);
  const now = today();
  const stale = Date.now() - NOT_SENT_AFTER_DAYS * 864e5;
  const out: Due[] = [];
  for (const t of (tracked ?? []) as unknown as {
    business_id: string; display_name: string | null; approached_on: string | null; followed_up_on: string | null; status_note_at: string | null; status_note_by: string | null;
    businesses: { name: string; status: string | null; site: string; url: string | null; kind: string; on_sheet: boolean } | null;
  }[]) {
    if (!t.businesses || t.businesses.status === "Removed") continue;
    // On a site the agent can use, the follow-ups are the agent's job (bizbot/broker/followups.py), not Tom's task.
    // Unless the agent got stuck on this one: then it's back with Tom.
    const enquiry = (enquiries ?? []).find((e) => e.business_id === t.business_id);
    if (agentFollowsUp(t.businesses) && !["Needs you", "Stopped", "Closed"].includes(enquiry?.status ?? "")) continue;
    const own = (drafts ?? []).filter((d) => d.business_id === t.business_id);
    const reply = (mail ?? []).find((m) => m.business_id === t.business_id && m.incoming);
    const next = followUpDue({
      approachedOn: t.approached_on, lastFollowUpOn: t.followed_up_on, today: now,
      // Tom's own note holds the next follow-up; the agent's "follow-up sent" note doesn't.
      noteOn: t.status_note_at && t.status_note_by !== "Agent" ? perthDay(t.status_note_at) : null,
      followUpsSent: own.filter((d) => d.template.startsWith("follow_up_") && d.status === "sent").length,
      lastReplyOn: reply ? perthDay(reply.sent_at) : null,
      // A refused draft is still in hand: Try again or Take back on its card, not a second copy.
      draftWaiting: own.some((d) => d.status === "queued" || d.status === "failed" || (d.status === "in_gmail" && Date.parse(d.in_gmail_at ?? "") > stale)),
    });
    if (!next) continue;
    const name = nameOf(t.businesses, t);
    const mine = (contacts ?? []).filter((c) => c.business_id === t.business_id);
    const last = [t.approached_on, t.followed_up_on].filter(Boolean).sort().pop() ?? "";
    out.push({
      id: t.business_id, name, days: next.days, last, page: link(t.business_id), next, canDraft: mine.length > 0,
      follow: followUpLink(name, mine, (mail ?? []).find((m) => m.business_id === t.business_id && m.thread_id)?.thread_id ?? null),
    });
  }
  return out.sort((a, b) => b.days - a.days);
}

/** The listing's site has an enquiry form the agent can fill, so it sends the follow-ups itself. */
export function agentFollowsUp(b: { site: string; url: string | null; kind: string; status: string | null; on_sheet?: boolean }): boolean {
  return b.kind === "sale" && AGENT_SITES.includes(b.site) && !!b.url && b.on_sheet !== false && !["Sold", "Removed"].includes(b.status ?? "");
}
