"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "./auth";
import { passDeal, unpassDeal } from "./actions";
import { db, link, today } from "./db";
import { wakeAgentsNow } from "./github";
import { forgetDead, markDead } from "./dead-numbers";
import { comesBackAfter, comingTitle, needsWords, noteLine, numberIn, type Outcome, outcomeOf, personIn, usualDay } from "./happened";
import { saysPass } from "./passing";
import { dayProblem, planRow } from "./schedule";
import { logTodo } from "./todo-log";
import { senderName } from "./waiting";

/** ref: the task or question it was said on, when there was one. day: when it comes back, null for no reminder. */
export type Told = { id: string; ref?: { key: string; title: string } | null; outcome: Outcome; words: string; day: string | null };
const KEPT = ["status_note", "status_note_by", "status_note_at", "where_now", "where_at", "waiting_on"] as const;
type Before = Record<(typeof KEPT)[number], string | null>;
type Task = { id: number; title: string; detail: string | null; payload: Record<string, unknown> | null; status: string };
export type Undo = { id: string; before: Before; task: Task | null; made: number | null; closed: string | null; dead: string | null; passedFrom?: string | null };
export type ToldResult = { problem?: string; line?: string; day?: string | null; undo?: Undo; compose?: number | null; passed?: boolean };

/**
 * What Tom did, from any card: his words become the deal's note and its history, the task closes or comes back on the
 * day he picked, and the agents read it straight away. Nothing is sent to anyone.
 */
export async function tellDesk(told: Told): Promise<ToldResult> {
  const who = await requireUser();
  const id = String(told?.id ?? ""), outcome = outcomeOf(String(told?.outcome))?.key;
  const words = String(told?.words ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!id || !outcome) return { problem: "Pick what happened first." };
  if (needsWords(outcome) && !words) return { problem: outcome === "spoke" ? "Write what they said, in a few words." : "Write what happened, in a few words." };
  const day = told.day ? String(told.day) : comesBackAfter(outcome) ? usualDay(outcome, today()) : null;
  const wrongDay = day ? dayProblem(day, today()) : null;
  if (wrongDay) return { problem: wrongDay };

  const { data: t } = await db().from("tracking").select(KEPT.join(", ")).eq("business_id", id).is("archived_at", null).maybeSingle();
  if (!t) return { problem: "This business isn't in the pipeline." };
  const before = t as unknown as Before;
  const key = String(told.ref?.key ?? ""), title = told.ref?.title ? String(told.ref.title).slice(0, 300) : null;
  const task = await taskOf(id, key, title);
  const about = task?.title ?? title ?? "";
  const number = outcome === "wrong_number" ? numberIn(about) ?? await onlyNumber(id) : null;
  const person = personIn(about) ?? await contactName(id);
  const line = noteLine({ outcome, who: person, number, words, day });
  const at = new Date().toISOString();

  // His words say he's letting it go: that's the decision, and the desk's usual pass follows.
  if (saysPass(words)) {
    const { error } = await db().from("tracking").update({ status_note: line, status_note_by: who, status_note_at: at }).eq("business_id", id);
    if (error) throw new Error(error.message);
    await db().from("activity").insert({ business_id: id, who, text: `Status: ${line}` });
    const passed = await passDeal(id, words);
    if (passed.from) { refresh(id); return { line, passed: true, compose: passed.compose, undo: { id, before, task: null, made: null, closed: null, dead: null, passedFrom: passed.from } }; }
  }

  // The task it was said on. Nobody reached: the same task comes back. Otherwise it's done, and a new one only if he asked.
  const undo: Undo = { id, before, task: task ? { id: task.id, title: task.title, detail: task.detail, payload: task.payload, status: task.status } : null, made: null, closed: null, dead: null };
  const mark = { outcome, by: who, at };
  const stays = Boolean(task) && outcome !== "spoke";
  const next = day ? comingTitle({ outcome, title: about || null, who: person, number }) : null;
  if (task && stays) {
    // "Something else" with no day is only a note: the task stays where it is.
    const { error } = await db().from("actions").update({
      ...(next ? { title: next.slice(0, 300) } : {}), detail: line, payload: { ...(task.payload ?? {}), told: mark, ...(day ? { due_on: day } : {}) },
    }).eq("id", task.id).eq("status", "open");
    if (error) throw new Error(error.message);
  } else {
    if (task) {
      const { error } = await db().from("actions").update({ status: "done", decided_by: who, decided_at: at, payload: { ...(task.payload ?? {}), told: mark } }).eq("id", task.id);
      if (error) throw new Error(error.message);
    } else if (/^(?:reply|docs|meeting|follow):/.test(key) && outcome !== "note") {
      const { error } = await db().from("actions").upsert({ business_id: id, key, kind: key.split(":")[0], title: about || key, proposed_by: "Deal desk", status: "done", decided_by: who, decided_at: at }, { onConflict: "business_id,key" });
      if (error) throw new Error(error.message);
      await db().from("settings").delete().eq("key", planRow(id, key));
      undo.closed = key;
    }
    if (next && day) {
      const { data: made, error } = await db().from("actions").insert({ business_id: id, key: `again:${at}`, kind: "ask", title: next.slice(0, 300), detail: line, proposed_by: "Agent", status: "open",
        payload: { kind: "next_step", due_on: day, told: mark } }).select("id").single();
      if (error) throw new Error(error.message);
      undo.made = made.id as number;
    }
  }
  if (number) undo.dead = await markDead(number, who);
  const { error } = await db().from("tracking").update({ status_note: line, status_note_by: who, status_note_at: at, where_now: line, where_at: at, waiting_on: day ? "tom" : "nobody" }).eq("business_id", id);
  if (error) throw new Error(error.message);
  await db().from("activity").insert({ business_id: id, who, text: `Status: ${line}` }); // the tracker reads his words next, and says who has it
  await logTodo({ by: who, business_id: id, item_key: key || "update", item_kind: key.split(":")[0] || "update", event: "done", title: about || line, detail: { outcome, back: day, words: words || null } });
  await wakeAgentsNow(who, link(id)).catch(() => {});
  refresh(id);
  return { line, day, undo };
}

/** Takes the last update back: the note, the task and the reminder are as they were. */
export async function untellDesk(undo: Undo): Promise<void> {
  const who = await requireUser();
  const id = String(undo?.id ?? "");
  if (!id) return;
  if (undo.passedFrom) await unpassDeal(id, undo.passedFrom);
  const before = Object.fromEntries(KEPT.map((k) => [k, undo.before?.[k] ?? null]));
  const { error } = await db().from("tracking").update(before).eq("business_id", id);
  if (error) throw new Error(error.message);
  if (undo.task) await db().from("actions").update({ title: undo.task.title, detail: undo.task.detail, payload: undo.task.payload, status: "open", decided_by: null, decided_at: null }).eq("id", Number(undo.task.id)).eq("business_id", id);
  if (undo.made) await db().from("actions").delete().eq("id", Number(undo.made)).eq("business_id", id).like("key", "again:%");
  if (undo.closed) await db().from("actions").delete().eq("business_id", id).eq("key", String(undo.closed)).eq("proposed_by", "Deal desk");
  if (undo.dead) await forgetDead(String(undo.dead), who);
  await db().from("activity").insert({ business_id: id, who, text: "Undid: the last update" });
  refresh(id);
}

function refresh(id: string): void {
  revalidatePath("/");
  revalidatePath("/pipeline");
  revalidatePath(link(id));
}

/** The open task he said it on: by its number, or the one behind the question on the card. */
async function taskOf(id: string, key: string, title: string | null): Promise<Task | null> {
  const ask = /^ask:(\d+)$/.exec(key);
  const rows = db().from("actions").select("id, title, detail, payload, status").eq("business_id", id).eq("status", "open");
  if (ask) return (await rows.eq("id", Number(ask[1])).maybeSingle()).data as Task | null;
  if (key !== "move:job" || !title) return null;
  return ((await rows.eq("title", title).order("created_at", { ascending: false }).limit(1)).data?.[0] ?? null) as Task | null;
}

/** Who this deal is with: the person who wrote last, else the first contact. */
async function contactName(id: string): Promise<string> {
  const [{ data: mail }, { data: people }] = await Promise.all([
    db().from("mail").select("sender").eq("business_id", id).eq("incoming", true).or("checked.is.null,checked.eq.this").order("sent_at", { ascending: false }).limit(1),
    db().from("contacts").select("name").eq("business_id", id).not("name", "is", null).order("added_at").limit(1),
  ]);
  const name = mail?.[0]?.sender ? senderName(mail[0].sender).split("|")[0].trim() : people?.[0]?.name?.trim();
  return name && !name.includes("@") ? name.slice(0, 60) : "the broker";
}

/** The deal's phone number when it has exactly one: with two, the desk can't know which one is dead. */
async function onlyNumber(id: string): Promise<string | null> {
  const { data } = await db().from("contacts").select("phone").eq("business_id", id).not("phone", "is", null);
  const found = [...new Set((data ?? []).map((c) => numberIn(c.phone as string)).filter(Boolean))];
  return found.length === 1 ? found[0]! : null;
}
