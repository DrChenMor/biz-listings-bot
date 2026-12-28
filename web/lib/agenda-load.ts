/** Everything on the desk with a day: meetings, getting ready for them, next steps and planned tasks. Server only. */
import { addDays, deskMeetings, meetingItems } from "./agenda-rules";
import { db, link, nameOf, PASSED, today } from "./db";
import type { Entry } from "./schedule";
import { todoMeta } from "./todo-meta";
import type { Waiting } from "./waiting";
import { readPlans, tomsFollowUps, waitingFor } from "./waiting-load";

type Row = { business_id: string; display_name: string | null; meeting_on: string | null; next_step: string | null; next_due: string | null; stage: string; businesses: { name: string } };
type Listed = { business_id: string; day: string; time?: string | null; kind?: string | null; with?: string | null };

/**
 * waiting: what waits for Tom, planned tasks included, when the page has loaded it already. asking: the question each
 * business is on (its state), so a planned question that has since been answered doesn't stay on the calendar.
 */
export async function deskAgenda(waiting?: Map<string, Waiting[]>, asking?: Map<string, string>): Promise<Entry[]> {
  const now = today();
  const from = addDays(now, -62);
  const [{ data: tracked }, { data: listedRow }, plans, { data: asks }] = await Promise.all([
    db().from("tracking").select("business_id, display_name, meeting_on, next_step, next_due, stage, businesses(name)").is("archived_at", null).neq("stage", PASSED),
    db().from("settings").select("value").eq("key", "meetings").maybeSingle(),
    readPlans(),
    waiting ? Promise.resolve({ data: [] }) : db().from("actions").select("business_id").eq("status", "open").not("payload->>due_on", "is", null),
  ]);
  const rows = (tracked ?? []) as unknown as Row[];
  const deals = new Map(rows.map((r) => [r.business_id, { id: r.business_id, name: nameOf(r.businesses, r), stage: r.stage, href: link(r.business_id) }]));
  if (!waiting) {
    const ids = [...new Set([...plans.map((p) => p.id), ...(asks ?? []).map((a) => a.business_id as string)])].filter((id) => deals.has(id));
    waiting = ids.length ? await waitingFor(ids, plans.some((p) => p.key.startsWith("follow:")) ? await tomsFollowUps() : new Map(), true) : new Map();
  }
  let listed: Listed[] = [];
  try { listed = JSON.parse(listedRow?.value ?? "[]"); } catch { listed = []; }

  const meetings = deskMeetings(
    listed.filter((m) => deals.has(m.business_id) && m.day >= from).map((m) => ({ id: m.business_id, name: deals.get(m.business_id)!.name, day: m.day, time: m.time, kind: m.kind, with: m.with, href: link(m.business_id) })),
    rows.filter((r) => r.meeting_on && r.meeting_on >= from).map((r) => ({ id: r.business_id, name: deals.get(r.business_id)!.name, day: r.meeting_on!, href: link(r.business_id) })));
  const out: Entry[] = meetings.flatMap((m) => meetingItems([m], now).map((it) => ({
    uid: `${it.kind}:${m.id}:${it.day}`, day: it.day, time: it.time, kind: it.kind as "meeting" | "prep", title: it.title, deal: deals.get(m.id)!, href: it.href,
  })));
  for (const r of rows) {
    if (r.next_step && r.next_due) out.push({ uid: `${r.business_id}|next`, day: r.next_due < now ? now : r.next_due, kind: "next", title: r.next_step, deal: deals.get(r.business_id)!, key: "next", href: link(r.business_id) });
  }
  for (const [id, items] of waiting) {
    const deal = deals.get(id);
    if (!deal) continue;
    for (const w of items) if (w.due) out.push({ uid: `${id}|${w.key}`, day: w.due < now ? now : w.due, kind: "task", title: todoMeta(w, deal.href).title, deal, key: w.key, href: `${deal.href}#actions` });
  }
  for (const p of plans) {
    const deal = deals.get(p.id);
    if (!deal || !p.key.startsWith("move:") || (asking && asking.get(p.id) !== p.key.slice(5))) continue;
    if (p.due >= now) out.push({ uid: `${p.id}|${p.key}`, day: p.due, kind: "task", title: p.title, deal, key: p.key, href: `${deal.href}#actions` });
  }
  return out;
}
