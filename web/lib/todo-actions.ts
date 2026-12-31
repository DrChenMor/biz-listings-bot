"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "./auth";
import { db, link } from "./db";
import { startWorkflow, wakeAgentsNow } from "./github";
import { logEvent } from "./log";
import { logTodo } from "./todo-log";
import { afterAgentDone, passDeal, unpassDeal } from "./actions";
import { markDead } from "./dead-numbers";
import { numberIn, saysDeadNumber } from "./happened";
import { saysPass } from "./passing";
import { planRow } from "./schedule";

/** What the To do list knows about a task when Tom taps it. */
export type TodoRef = { id: string; key: string; kind: string; agentKind?: string | null; title: string; at: string };

async function note(id: string, who: string, text: string): Promise<void> {
  const { error } = await db().from("activity").insert({ business_id: id, who, text });
  if (error) throw new Error(error.message);
}

function refresh(id: string): void {
  revalidatePath("/");
  revalidatePath(link(id));
}

/**
 * Done or Not needed, from the To do list's tick. Kept by key so the task doesn't come back. "I've done it" on a
 * confidentiality form (next) starts the agent's run, which proposes the next email.
 */
export async function todoClose(ref: TodoRef, decision: "done" | "skipped", next = false, why: string | null = null): Promise<{ compose: number | null; passedFrom?: string | null }> {
  const reason = why?.trim().slice(0, 300) || null;
  const who = await requireUser();
  const decided = { status: decision, decided_by: who, decided_at: new Date().toISOString() };
  const ask = /^ask:(\d+)$/.exec(ref.key);
  const { error } = ask
    ? await db().from("actions").update(decided).eq("id", Number(ask[1])).eq("business_id", ref.id)
    : await db().from("actions").upsert(
      { business_id: ref.id, key: ref.key, kind: ref.key.split(":")[0] || "item", title: ref.title.slice(0, 300) || ref.key, proposed_by: "Deal desk", ...decided },
      { onConflict: "business_id,key" },
    );
  if (error) throw new Error(error.message);
  if (!ask) await db().from("settings").delete().eq("key", planRow(ref.id, ref.key)); // it's closed: its planned day goes too
  // "Is this email about this deal?" Done means yes; Not needed means it's about another business.
  if (ask && ref.agentKind === "which_deal") {
    const { data: act } = await db().from("actions").select("payload").eq("id", Number(ask[1])).maybeSingle();
    const gmail = (act?.payload as { gmail_id?: string } | null)?.gmail_id;
    if (gmail) await db().from("mail").update({ checked: decision === "done" ? "this" : "other", checked_at: new Date().toISOString() })
      .eq("gmail_id", gmail).eq("business_id", ref.id);
  }
  // The task's own step on Tom's yes (pass and email, add to the calendar): an email to open, if there is one.
  const compose = ask && decision === "done" ? await afterAgentDone(ref.id, Number(ask[1])) : null;
  await note(ref.id, who, `${decision === "done" ? "Done" : "Not needed"}: ${ref.title}${reason ? `. Why: ${reason}` : ""}`);
  // The reason goes in the learning log with the task's name, so the agents (and we) see what went wrong.
  const detail = { ...(next ? { agent_next: true } : {}), ...(reason ? { why: reason } : {}) };
  await logTodo({ by: who, business_id: ref.id, item_key: ref.key, item_kind: ref.kind, agent_kind: ref.agentKind, event: decision, title: ref.title, since: ref.at, detail: Object.keys(detail).length ? detail : null });
  // "The phone number is not working" (30 Dec): the same call was back on his list three minutes later.
  const number = reason && saysDeadNumber(reason) ? numberIn(reason) ?? numberIn(ref.title) : null;
  if (number) await markDead(number, who);
  // "Not needed: I will pass on this business" is about the deal (18 Dec). On "is this email about this deal?"
  // only the word pass itself counts: "not for us" there means the email.
  if (reason && saysPass(reason) && (ref.agentKind !== "which_deal" || /pass|וותר|פאס/i.test(reason))) {
    const passed = await passDeal(ref.id, reason);
    if (passed.from) {
      refresh(ref.id);
      return { compose: passed.compose, passedFrom: passed.from };
    }
  }
  if (ask && decision === "done" && next) {
    const started = await startWorkflow("agent-replies.yml");
    if (started.problem) await logEvent("error", `Couldn't start the agent's next step: ${started.problem}`, ref.id, who, link(ref.id));
  } else if (decision !== "done") {
    // "Not needed": the agents take back what hangs on it now, not at the next half hour.
    await wakeAgentsNow(who, link(ref.id)).catch(() => {});
  }
  refresh(ref.id);
  return { compose };
}

/** Undo on the To do list: the task comes back as it was. */
export async function todoReopen(ref: TodoRef, passedFrom: string | null = null): Promise<void> {
  const who = await requireUser();
  if (passedFrom) await unpassDeal(ref.id, passedFrom);
  const ask = /^ask:(\d+)$/.exec(ref.key);
  const { error } = ask
    ? await db().from("actions").update({ status: "open", decided_by: null, decided_at: null }).eq("id", Number(ask[1])).eq("business_id", ref.id)
    : await db().from("actions").delete().eq("business_id", ref.id).eq("key", ref.key);
  if (error) throw new Error(error.message);
  await note(ref.id, who, `Undid: ${ref.title}`);
  await logTodo({ by: who, business_id: ref.id, item_key: ref.key, item_kind: ref.kind, agent_kind: ref.agentKind, event: "undone", title: ref.title, since: ref.at });
  refresh(ref.id);
}

/** Opening a task or one of its links: only logged, for learning what Tom looks at first. */
export async function todoSeen(ref: TodoRef, event: "opened" | "link", url?: string): Promise<void> {
  const who = await requireUser();
  await logTodo({ by: who, business_id: ref.id || null, item_key: ref.key, item_kind: ref.kind, agent_kind: ref.agentKind, event, title: ref.title, since: ref.at, detail: url ? { url: url.slice(0, 500) } : null });
}

/**
 * The daily review of new businesses: Interested puts it on the Shortlist (and marks it), Not for us marks it so it
 * doesn't come back. Every choice goes to the learning log, for the agent that will one day pick businesses for Tom.
 */
export async function reviewNewBusiness(id: string, choice: "interested" | "not", name: string): Promise<void> {
  const who = await requireUser();
  const mark = choice === "interested" ? "Interested" : "Not for us";
  const { error } = await db().from("reviews").upsert({ business_id: id, mark, marked_by: who, marked_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  if (choice === "interested") {
    const { data: t } = await db().from("tracking").select("business_id").eq("business_id", id).maybeSingle();
    if (!t) await db().from("tracking").insert({ business_id: id, stage: "Shortlist", owner: who, updated_at: new Date().toISOString() });
  }
  await note(id, who, choice === "interested" ? "Interested: added to the Shortlist" : "Not for us");
  // Interested means go: the starter agent sends the first enquiry, or asks Tom to.
  if (choice === "interested") await startWorkflow("agent-replies.yml");
  await logTodo({ by: who, business_id: id, item_key: `new:${id}`, item_kind: "new_listing", event: "reviewed", title: name, detail: { choice } });
  revalidatePath("/");
}
