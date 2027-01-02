"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "./auth";
import { db, link, today } from "./db";
import { dayProblem, planRow, type PlanRef, readPlan, shortDay } from "./schedule";
import { readPlans } from "./waiting-load";

const KEYS = /^(ask:\d+|next|check|(reply|docs|meeting|follow|draft|proposal|move):.{1,200})$/;

/**
 * Give a task a day, or take the day away (null): it leaves the list and comes back on that day. Works for every kind of
 * task. Nothing is sent and no one is told. Problems come back as words to show.
 */
export async function planOn(ref: PlanRef, day: string | null): Promise<{ problem?: string }> {
  const who = await requireUser();
  const id = String(ref?.id ?? ""), key = String(ref?.key ?? ""), title = String(ref?.title ?? "").slice(0, 200) || "a task";
  if (!id || !KEYS.test(key)) return { problem: "That can't be planned from here." };
  const problem = day === null ? null : dayProblem(String(day), today());
  if (problem) return { problem };
  const at = new Date().toISOString();
  const ask = /^ask:(\d+)$/.exec(key);
  if (key === "check") {
    // A reminder on a business that waits for someone else: a small task of its own, for that day.
    if (!day) return { problem: "Pick a day for the reminder." };
    const { data: t } = await db().from("tracking").select("business_id").eq("business_id", id).is("archived_at", null).maybeSingle();
    if (!t) return { problem: "This business isn't in the pipeline." };
    const { error } = await db().from("actions").insert({ business_id: id, key: `again:${at}`, kind: "ask", title, detail: `${who} asked to be reminded`, proposed_by: "Agent", status: "open",
      payload: { kind: "next_step", own: true, due_on: day, told: { outcome: "note", by: who, at } } });
    if (error) throw new Error(error.message);
  } else if (key === "next") {
    if (!day) return { problem: "A next step needs a day." };
    const { data, error } = await db().from("tracking").update({ next_due: day, updated_at: at }).eq("business_id", id).not("next_step", "is", null).select("business_id");
    if (error) throw new Error(error.message);
    if (!data?.length) return { problem: "That step isn't there any more." };
  } else if (ask) {
    const { data: a } = await db().from("actions").select("payload").eq("id", Number(ask[1])).eq("business_id", id).eq("status", "open").maybeSingle();
    if (!a) return { problem: "That task is already closed." };
    const payload = { ...((a.payload ?? {}) as Record<string, unknown>) };
    if (day) payload.due_on = day; else delete payload.due_on;
    const { error } = await db().from("actions").update({ payload }).eq("id", Number(ask[1]));
    if (error) throw new Error(error.message);
  } else if (day) {
    const { data: b } = await db().from("businesses").select("id").eq("id", id).maybeSingle();
    if (!b) return { problem: "That business isn't on the desk." };
    const value = JSON.stringify({ id, key, due: day, title, by: who });
    if (!readPlan(value)) return { problem: "That day didn't save." };
    const { error } = await db().from("settings").upsert({ key: planRow(id, key), value, updated_by: who, updated_at: at });
    if (error) throw new Error(error.message);
    // Plans two months past their day are for tasks long gone.
    const old = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
    const stale = (await readPlans()).filter((p) => p.due < old).map((p) => planRow(p.id, p.key));
    if (stale.length) await db().from("settings").delete().in("key", stale);
  } else {
    const { error } = await db().from("settings").delete().eq("key", planRow(id, key));
    if (error) throw new Error(error.message);
  }
  await db().from("activity").insert({ business_id: id, who, text: day && key === "check" ? `Reminder for ${shortDay(day)}: ${title}` : day ? `Planned "${title}" for ${shortDay(day)}` : `Took "${title}" back to today` });
  revalidatePath("/");
  revalidatePath(link(id));
  return {};
}
