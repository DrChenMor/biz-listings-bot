/**
 * The Actions box: what's waiting for Tom on each deal. Worked out from what the desk already knows (a reply not yet
 * answered, documents that arrived, a draft left in Gmail, a meeting that has happened, a follow-up due), plus what Tom
 * or Chen asked for and, later, what an agent proposes. No AI. Done and Skip are kept in the actions table by key, so a
 * dismissed item stays gone; most items also go by themselves once the thing is done (Tom replies, the stage moves).
 * The rules are pure, so the tests run them straight in Node.
 */
import { isNda } from "./nda.ts";
import type { FollowUp } from "./steps";

export type MailRow = {
  gmail_id: string; business_id: string; thread_id: string | null; sent_at: string; incoming: boolean;
  sender: string | null; subject: string | null; attachments: string[] | null;
  /** The mail sorter's check: "other" or "none" means it isn't about this deal, so it makes no task here. */
  checked?: string | null;
};
export type DraftRow = {
  id: number; business_id: string; template: string; status: string; in_gmail_at: string | null;
  gmail_message_id: string | null; error: string | null;
  question?: string | null; body?: string; recipients?: string[]; made_at?: string;
};
export type ActionRow = {
  id: number; business_id: string; key: string | null; kind: string; title: string; detail: string | null;
  proposed_by: string; status: string; created_at: string; payload?: AgentPayload | null;
};

/** What an agent's item carries: the links in the broker's email, and the online form the agent can sign. */
export type AgentPayload = {
  /** What the task is about: nda, documents, decide (the analyst's review), download, read_failed... */
  kind?: string; recommend?: "meet" | "bundle" | "more_info" | "pass"; after_meeting?: boolean; verdict?: string; missing?: string[]; decision?: string;
  links?: { url: string; purpose: string; label: string }[]; nda_url?: string; gmail_id?: string;
  /** A send Tom does by hand (send_form): the message, already cut to the site's limit. */
  message?: string; enquiry_id?: number;
  /** He added it for himself: no agent touches it (bizbot/broker/toms.py). */
  own?: boolean;
  /** The Perth day Tom planned it for (YYYY-MM-DD). */
  due_on?: string;
  /** What Tom said happened on it (happened.ts), and when. */
  told?: { outcome: string; by: string; at: string };
  sign?: { state: "queued" | "working" | "done" | "stopped"; note?: string; requested_by?: string; requested_at?: string };
};

/** due: the Perth day it was planned for (YYYY-MM-DD), when it was. */
export type Waiting = { due?: string } & (
  | { kind: "docs"; key: string; at: string; who: string; files: string[]; thread: string | null }
  | { kind: "reply"; key: string; at: string; who: string; subject: string; thread: string | null }
  | { kind: "meeting"; key: string; at: string; day: string }
  | { kind: "follow"; key: string; at: string; next: FollowUp }
  | { kind: "draft"; key: string; at: string; draft: number; template: string; days: number; message: string | null; failed: string | null }
  | { kind: "proposal"; key: string; at: string; draft: number; template: string; question: string; body: string; to: string }
  | { kind: "ask"; key: string; at: string; action: number; title: string; detail: string | null; by: string; payload?: AgentPayload | null });

/** A draft left in Gmail this many days is worth a nudge (after 14 it counts as not sent, see outcomes.ts). */
export const DRAFT_WAIT_DAYS = 2;
/** Documents arriving at these stages suggest moving to Documents in. */
const DOC_STAGES = new Set(["Approached", "NDA signed"]);
export const ORDER: Waiting["kind"][] = ["proposal", "ask", "docs", "reply", "meeting", "follow", "draft"];

/** Files that are documents, not logos or pictures pasted into an email signature, nor calendar invites. */
export function documents(files: string[] | null | undefined): string[] {
  return (files ?? []).filter((f) => !/\.(png|jpe?g|gif|bmp|webp|heic|ics)$/i.test(f));
}

/**
 * Emails no person wrote: a site's copy of Tom's own enquiry, calendar replies, no-reply senders. They're still copied
 * to the deal; they just don't wait for an answer.
 */
export function automatic(m: { sender: string | null; subject: string | null }): boolean {
  return /no-?reply|do-?not-?reply|notifications?@|mailer-daemon/i.test(m.sender ?? "")
    || /^(copy of enquiry|accepted:|declined:|tentatively accepted:|invitation:|updated invitation|automatic reply|out of office|welcome to|your enquiry has been (sent|received)|thank you for your enquiry)/i.test((m.subject ?? "").trim());
}

/** "Jo Smith <jo@x.com>" as "Jo Smith"; a bare address as itself. */
export function senderName(header: string | null): string {
  const text = (header ?? "").trim();
  const named = text.replace(/<[^>]*>/g, "").replace(/"/g, "").trim();
  return named || text.replace(/[<>]/g, "") || "Someone";
}

export function waitingItems(p: {
  stage: string; meetingOn: string | null; mail: MailRow[]; drafts: DraftRow[]; actions: ActionRow[];
  followUp?: FollowUp | null; today: string; now: number;
  /** The days tasks were planned for, by key (schedule.ts). */
  plans?: Map<string, string>;
  /** Also the ones planned for a later day, each with its due. Otherwise they wait out of sight until their day. */
  planned?: boolean;
}): Waiting[] {
  const closed = new Set(p.actions.filter((a) => a.key && a.status !== "open").map((a) => a.key as string));
  const items: Waiting[] = [];
  const mail = [...p.mail].filter((m) => m.checked !== "other" && m.checked !== "none").sort((a, b) => b.sent_at.localeCompare(a.sent_at));
  const lastOut = mail.find((m) => !m.incoming)?.sent_at ?? "";

  // Documents: the latest email with real files, while the deal is before Documents in.
  // An NDA to sign isn't the business's documents arriving.
  const papers = (m: { attachments: string[] | null }) => documents(m.attachments).filter((f) => !isNda(f));
  const docs = DOC_STAGES.has(p.stage) ? mail.find((m) => m.incoming && papers(m).length) : undefined;
  if (docs) items.push({ kind: "docs", key: `docs:${docs.gmail_id}`, at: docs.sent_at, who: senderName(docs.sender), files: papers(docs), thread: docs.thread_id });

  // A reply: the latest email from them that came after Tom last wrote. When the agent already read it (its item or its
  // proposed answer is here), that item says what to do instead.
  const reply = mail.find((m) => m.incoming && !automatic(m));
  const agentHasIt = (id: string) => p.actions.some((a) => a.key === `agent:${id}`) || p.drafts.some((d) => d.status === "proposed");
  // A decision on the analyst's review waiting for Tom covers their latest email: one task, not two (Tom's note).
  const deciding = p.actions.some((a) => a.status === "open" && a.payload?.kind === "decide");
  if (reply && reply.sent_at > lastOut && reply.gmail_id !== docs?.gmail_id && !agentHasIt(reply.gmail_id) && !deciding) {
    items.push({ kind: "reply", key: `reply:${reply.gmail_id}`, at: reply.sent_at, who: senderName(reply.sender), subject: reply.subject ?? "(no subject)", thread: reply.thread_id });
  }

  if (p.stage === "First meet" && p.meetingOn && p.meetingOn < p.today) {
    items.push({ kind: "meeting", key: `meeting:${p.meetingOn}`, at: p.meetingOn, day: p.meetingOn });
  }

  if (p.followUp) {
    const which = p.followUp.kind === "follow_up" ? p.followUp.template : "archive";
    items.push({ kind: "follow", key: `follow:${which}`, at: p.today, next: p.followUp });
  }

  for (const d of p.drafts) {
    if (d.status === "proposed") {
      items.push({ kind: "proposal", key: `proposal:${d.id}`, at: d.made_at ?? new Date(p.now).toISOString(), draft: d.id, template: d.template,
        question: d.question || "Can I send this reply?", body: d.body ?? "", to: (d.recipients ?? []).join(", ") });
      continue;
    }
    const since = d.in_gmail_at ? Date.parse(d.in_gmail_at) : NaN;
    const days = Number.isFinite(since) ? Math.floor((p.now - since) / 864e5) : 0;
    if (d.status === "failed" || (d.status === "in_gmail" && days >= DRAFT_WAIT_DAYS)) {
      items.push({
        kind: "draft", key: `draft:${d.id}`, at: d.status === "failed" ? new Date(p.now).toISOString() : d.in_gmail_at ?? "", draft: d.id, template: d.template, days,
        message: d.gmail_message_id, failed: d.status === "failed" ? d.error ?? "Gmail refused it" : null,
      });
    }
  }

  for (const a of p.actions) {
    // Asks typed by Tom or Chen have no key; the agent's items have one (so it never adds the same twice) and show too.
    if (a.status === "open" && (!a.key || a.proposed_by === "Agent")) {
      items.push({ kind: "ask", key: `ask:${a.id}`, at: a.created_at, action: a.id, title: a.title, detail: a.detail, by: a.proposed_by, payload: a.payload ?? null });
    }
  }

  // A task planned for a later day waits there (the calendar) and comes back on the day.
  return items.filter((i) => !closed.has(i.key))
    .map((i) => {
      const due = (i.kind === "ask" ? i.payload?.due_on : null) ?? p.plans?.get(i.key);
      return due ? { ...i, due } : i;
    })
    .filter((i) => p.planned || !i.due || i.due <= p.today)
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.at.localeCompare(a.at));
}

/** One line saying what an item is, for Today, the Pipeline and the morning email. */
export function headline(w: Waiting): string {
  switch (w.kind) {
    case "docs": return `${w.who} sent ${w.files.length === 1 ? w.files[0] : `${w.files.length} documents`}: move to Documents in?`;
    case "reply": return `${w.who} replied: ${w.subject}`;
    case "meeting": return `The first meeting was on ${w.day}: send the Continue email?`;
    case "follow": return w.next.kind === "archive" ? `Three follow-ups and no reply in ${w.next.days} days: archive it?` : `Follow-up ${w.next.number} is due (${w.next.days} days, no reply)`;
    case "draft": return w.failed ? `Gmail refused a draft: ${w.failed}` : `A draft has waited in Gmail ${w.days} days`;
    case "ask": return w.title;
    case "proposal": return w.question;
  }
}
