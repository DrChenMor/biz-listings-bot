/**
 * Drafts the deal buttons put into Tom's Gmail. The website writes the email and queues it; the Apps Script in Tom's
 * deals account makes the Gmail draft within 5 minutes (GET /api/drafts, then /api/drafts/done); the email copier then
 * sees whether Tom sent it as it was, edited it, or left it. Nothing here sends email.
 */
import { addDays } from "./agenda-rules";
import { db, DEALS_INBOX, nameOf, today } from "./db";
import { calendarEvents } from "./google";
import { freeSlots, timesText } from "./meeting-times";
import { draftOutcome } from "./outcomes";
import { daysBetween } from "./schedule";
import { blanks, DEFAULT_TEMPLATES, draftProblem, draftVars, fill, pickRecipients, replySubject, type Template } from "./templates";

export type Draft = {
  id: number; business_id: string; template: string; recipients: string[]; subject: string; body: string;
  thread_id: string | null; status: string; error: string | null; gmail_message_id: string | null; outcome: string | null;
  similarity: number | null; made_by: string | null; made_at: string; in_gmail_at: string | null; sent_at: string | null;
  replied_at: string | null;
};

/** Every template: Tom's wording where he changed it, the starting version otherwise. */
export async function templates(): Promise<Record<string, Template & { edited: boolean }>> {
  const { data, error } = await db().from("templates").select("key, subject, body");
  if (error) throw new Error(error.message);
  const out: Record<string, Template & { edited: boolean }> = {};
  for (const [key, t] of Object.entries(DEFAULT_TEMPLATES)) out[key] = { ...t, edited: false };
  for (const row of data ?? []) if (out[row.key]) out[row.key] = { ...out[row.key], subject: row.subject, body: row.body, edited: true };
  return out;
}

export async function settings(): Promise<Record<string, string>> {
  const { data, error } = await db().from("settings").select("key, value");
  if (error) throw new Error(error.message);
  return Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
}

export type Composed = { to: string[]; subject: string; body: string; thread_id: string | null; missing: string[]; blanks: string[] };

/**
 * The email a template makes for this business: who it goes to, the thread it replies in (the business's latest
 * one, so the history stays together), and anything missing. Used for the preview and when the button is pressed.
 */
export async function compose(businessId: string, key: string, extra: Record<string, string> = {}): Promise<Composed> {
  const [{ data: b }, { data: t }, { data: contacts }, { data: last }, all, set] = await Promise.all([
    db().from("businesses").select("name, url").eq("id", businessId).maybeSingle(),
    db().from("tracking").select("display_name").eq("business_id", businessId).maybeSingle(),
    db().from("contacts").select("email, name, role").eq("business_id", businessId).not("email", "is", null).order("added_at"),
    db().from("mail").select("thread_id, subject, incoming, sender, recipients").eq("business_id", businessId)
      .not("thread_id", "is", null).or("checked.is.null,checked.not.in.(other,none)")  // not an email about another business
      .order("sent_at", { ascending: false }).limit(1).maybeSingle(),
    templates(), settings(),
  ]);
  const template = all[key];
  if (!b || !template) throw new Error(`No business ${businessId} or template ${key}`);
  const who = pickRecipients(contacts ?? [], last ?? null, DEALS_INBOX);
  const times: Record<string, string> = /\{\{\s*times\s*\}\}/.test(template.body) && !extra.times ? { times: await meetingTimes() } : {};
  const vars = { ...times, ...draftVars({ business: nameOf(b, t), listingName: b.name, listingUrl: b.url, greet: who.greet, settings: set }), ...extra };
  const subject = last ? { text: replySubject(last.subject ?? ""), missing: [] } : fill(template.subject, vars);
  const body = fill(template.body, vars);
  return {
    to: who.to, subject: subject.text, body: body.text, thread_id: last?.thread_id ?? null,
    missing: [...new Set([...subject.missing, ...body.missing])], blanks: blanks(body.text),
  };
}

/** Three times Tom is free, from his Google Calendar, the desk's own meetings and his away days, in the email's words. */
async function meetingTimes(): Promise<string> {
  try {
    const day = today();
    const [events, { data: set }, { data: asked }] = await Promise.all([
      calendarEvents(day, 16),
      db().from("settings").select("key, value").in("key", ["away", "meetings"]),
      db().from("drafts").select("body").eq("template", "meet_times").in("status", ["proposed", "queued", "sending", "in_gmail", "sent"]).gte("made_at", new Date(Date.now() - 14 * 864e5).toISOString()),
    ]);
    const kept = <T,>(key: string): T[] => { try { const v = JSON.parse(set?.find((s) => s.key === key)?.value ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
    const busy = [...events.flatMap((e) => (e.last ? Array.from({ length: Math.min(60, Math.max(1, daysBetween(e.day, e.last))) }, (_, i) => ({ day: addDays(e.day, i) })) : [{ day: e.day, start: e.time, end: e.end }])),
      ...kept<{ day: string; time?: string | null }>("meetings").map((m) => ({ day: m.day, start: m.time ?? undefined }))];
    const away = kept<{ who: string; from: string; until: string }>("away").filter((a) => a.who === "Tom");
    return timesText(freeSlots({ today: day, busy, away, offered: (asked ?? []).map((d) => d.body ?? "") }));
  } catch (e) {
    // Google isn't connected or didn't answer: the email asks for their times, as it used to.
    console.error("meeting times", e instanceof Error ? e.message : e);
    return timesText([]);
  }
}

/** An offer of times that has waited too long gets new ones. His own changes to the email stay. */
export async function freshTimes(businessId: string): Promise<string> {
  return (await compose(businessId, "meet_times")).body;
}

/** The meet email asks the broker for times when Tom has no booking link set, instead of being blocked. */
export async function buttonTemplate(key: string | null): Promise<string | null> {
  if (key !== "meet") return key;
  return (await settings()).booking_link?.trim() ? "meet" : "meet_times";
}

/** Queues the draft for the Apps Script. Returns what stopped it, or null when it's queued. */
export async function queueDraft(businessId: string, key: string, who: string): Promise<string | null> {
  const c = await compose(businessId, key);
  const problem = draftProblem(c);
  if (problem) return problem;
  const { error } = await db().from("drafts").insert({
    business_id: businessId, template: key, recipients: c.to, subject: c.subject, body: c.body, thread_id: c.thread_id, made_by: who,
  });
  if (error) throw new Error(error.message);
  return null;
}

export async function draftsFor(businessId: string): Promise<Draft[]> {
  const { data, error } = await db().from("drafts").select("*").eq("business_id", businessId).order("made_at", { ascending: false }).limit(10);
  if (error) throw new Error(error.message);
  return (data ?? []) as Draft[];
}

/**
 * Called for each email the copier saves. Tom's email in a draft's thread means he sent it: compare the two. Their
 * email after one Tom sent means they replied.
 */
export async function draftSeen(businessId: string, m: { threadId: string | null; date: string; body: string; incoming: boolean }): Promise<void> {
  if (m.incoming) {
    await db().from("drafts").update({ replied_at: m.date }).eq("business_id", businessId).eq("status", "sent")
      .is("replied_at", null).lt("sent_at", m.date);
    return;
  }
  if (!m.threadId) return;
  const { data } = await db().from("drafts").select("id, body, template").eq("business_id", businessId).eq("thread_id", m.threadId)
    .eq("status", "in_gmail").lte("made_at", m.date).order("made_at").limit(1).maybeSingle();
  if (!data) return;
  const r = draftOutcome(data.body, m.body);
  await db().from("drafts").update({ status: "sent", sent_at: m.date, outcome: r.outcome, similarity: r.similarity }).eq("id", data.id);
  const name = DEFAULT_TEMPLATES[data.template]?.name ?? data.template;
  await db().from("activity").insert({
    business_id: businessId, who: "Email copier",
    text: r.outcome === "as_is" ? `Tom sent the ${name} draft as it was` : `Tom sent the ${name} draft with edits (${Math.round(r.similarity * 100)}% kept)`,
  });
}
