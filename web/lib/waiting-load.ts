/** Loads what's waiting for Tom on many deals at once (rules in waiting.ts). Server only. */
import { db, nameOf, PASSED, today } from "./db";
import { followUpsDue } from "./followups";
import { PLAN, type Plan, readPlan } from "./schedule";
import type { FollowUp } from "./steps";
import { type ActionRow, type DraftRow, type MailRow, type Waiting, waitingItems } from "./waiting";

/**
 * The follow-ups that are Tom's: deals the agent enquired about are the Sender's job (it follows up by itself, and a
 * send it can't finish comes back as its own task). Today, the Pipeline and the deal page all use this one rule, so a
 * deal's tasks are the same everywhere (Tom's note, 16 Dec: "1 waiting" on the Pipeline, nothing on Today).
 */
export async function tomsFollowUps(): Promise<Map<string, FollowUp | null>> {
  const [due, { data: agentDeals }] = await Promise.all([followUpsDue(), db().from("enquiries").select("business_id")]);
  const agentOnIt = new Set((agentDeals ?? []).map((e) => e.business_id as string));
  return new Map(due.filter((d) => !agentOnIt.has(d.id)).map((d) => [d.id, d.next]));
}

/**
 * Emails to the broker still waiting for Tom's yes on deals he has passed on. The deal has left his list, but the email
 * hasn't gone: three of them sat unseen from 16 Dec because the Dashboard skips passed deals. Old questions on a passed
 * deal stay hidden: nobody needs those answers now.
 */
export async function passedEmails(): Promise<{ id: string; name: string; w: Waiting }[]> {
  const month = new Date(Date.now() - 30 * 864e5).toISOString();
  const { data: drafts } = await db().from("drafts").select("id, business_id, template, status, in_gmail_at, gmail_message_id, error, question, body, recipients, made_at")
    .eq("status", "proposed").neq("template", "Questions").gte("made_at", month);
  const ids = [...new Set((drafts ?? []).map((d) => d.business_id as string))];
  if (!ids.length) return [];
  const { data: passed } = await db().from("tracking").select("business_id, display_name, businesses(name)").in("business_id", ids).eq("stage", PASSED).is("archived_at", null);
  return ((passed ?? []) as unknown as { business_id: string; display_name: string | null; businesses: { name: string } | null }[]).flatMap((t) => {
    // One email a deal: the newest.
    const mine = ((drafts ?? []) as DraftRow[]).filter((d) => d.business_id === t.business_id).sort((a, b) => b.id - a.id).slice(0, 1);
    return waitingItems({ stage: PASSED, meetingOn: null, mail: [], drafts: mine, actions: [], today: today(), now: Date.now() })
      .map((w) => ({ id: t.business_id, name: nameOf(t.businesses ?? { name: t.business_id }, t), w: w.kind === "proposal" ? { ...w, template: "pass" } : w }));
  });
}

/** Every task planned for a day, except the agents' own tasks (their day is on the task). */
export async function readPlans(): Promise<Plan[]> {
  const { data } = await db().from("settings").select("value").like("key", `${PLAN}%`).limit(1000);
  return (data ?? []).flatMap((r) => readPlan(r.value) ?? []);
}

/** What waits for Tom on each business. planned: also what he planned for a later day, each with its due. */
export async function waitingFor(ids: string[], follows: Map<string, FollowUp | null> = new Map(), planned = false): Promise<Map<string, Waiting[]>> {
  const out = new Map<string, Waiting[]>();
  if (!ids.length) return out;
  const [{ data: tracked, error }, { data: mail }, { data: drafts }, { data: actions }, plans] = await Promise.all([
    db().from("tracking").select("business_id, stage, meeting_on").in("business_id", ids),
    db().from("mail").select("gmail_id, business_id, thread_id, sent_at, incoming, sender, subject, attachments, checked")
      .in("business_id", ids).order("sent_at", { ascending: false }).limit(3000),
    db().from("drafts").select("id, business_id, template, status, in_gmail_at, gmail_message_id, error, question, body, recipients, made_at")
      .in("business_id", ids).in("status", ["in_gmail", "failed", "proposed"]),
    db().from("actions").select("id, business_id, key, kind, title, detail, proposed_by, status, created_at, payload")
      .in("business_id", ids).or("status.eq.open,key.not.is.null"),
    readPlans(),
  ]);
  if (error) throw new Error(error.message);
  const now = Date.now();
  const day = today();
  for (const t of tracked ?? []) {
    const id = t.business_id as string;
    out.set(id, waitingItems({
      stage: t.stage, meetingOn: t.meeting_on, today: day, now, followUp: follows.get(id) ?? null, planned,
      plans: new Map(plans.filter((p) => p.id === id).map((p) => [p.key, p.due])),
      mail: ((mail ?? []) as MailRow[]).filter((m) => m.business_id === id),
      drafts: ((drafts ?? []) as DraftRow[]).filter((d) => d.business_id === id),
      actions: ((actions ?? []) as ActionRow[]).filter((a) => a.business_id === id),
    }));
  }
  return out;
}
