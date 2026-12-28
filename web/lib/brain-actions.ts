"use server";

import { redirect } from "next/navigation";
import { requireUser } from "./auth";
import { db } from "./db";
import { passDeal } from "./actions";
import { saysPass } from "./passing";

/** The agents a rule can be for (the names they use for the AI budget), plus every agent. */
const AGENTS = ["all", "Mail sorter", "Reply reader", "Reply writer", "NDA check", "Document reader", "Deal analyst", "Deal tracker", "Meeting analyst", "Task router", "Margaret"];

const back = (hash = "rules") => redirect(`/lessons?saved=1#${hash}`);
const clean = (text: FormDataEntryValue | null, max = 300) => String(text ?? "").replace(/\s+/g, " ").replace(/[—–]/g, ",").trim().slice(0, max);

/** A rule in Tom's words, for every agent or one. Active at once: the agents read it on their next run. */
export async function addRule(form: FormData): Promise<void> {
  const who = await requireUser();
  const rule = clean(form.get("rule"));
  const agent = AGENTS.includes(String(form.get("agent"))) ? String(form.get("agent")) : "all";
  if (rule) {
    const { error } = await db().from("agent_rules").insert({ agent, rule, status: "active", made_by: who, why: clean(form.get("why"), 200) || null });
    if (error) throw new Error(error.message);
  }
  back();
}

/** Change a rule's words or which agent it's for; a proposed one becomes active (Tom made it his). */
export async function changeRule(form: FormData): Promise<void> {
  const who = await requireUser();
  const rule = clean(form.get("rule"));
  const agent = AGENTS.includes(String(form.get("agent"))) ? String(form.get("agent")) : "all";
  if (rule) {
    const { error } = await db().from("agent_rules").update({ rule, agent, status: "active", changed_by: who, changed_at: new Date().toISOString() })
      .eq("id", Number(form.get("id")));
    if (error) throw new Error(error.message);
  }
  back();
}

/** Turn a rule on or off, accept the coach's proposal, or say no to it. */
export async function setRule(form: FormData): Promise<void> {
  const who = await requireUser();
  const status = String(form.get("status"));
  if (["active", "off", "declined"].includes(status)) {
    const { error } = await db().from("agent_rules").update({ status, changed_by: who, changed_at: new Date().toISOString() }).eq("id", Number(form.get("id")));
    if (error) throw new Error(error.message);
  }
  back();
}

/** Tom's correction of what the agents took from one of his answers: they read it in place of the answer. */
export async function correctLesson(form: FormData): Promise<void> {
  const who = await requireUser();
  const correction = clean(form.get("correction"), 400) || null;
  const { error } = await db().from("agent_lessons").update({ correction, ignored: false, corrected_by: who, corrected_at: new Date().toISOString() })
    .eq("id", Number(form.get("id")));
  if (error) throw new Error(error.message);
  back("learned");
}

/** Forget a lesson (the agents stop reading it), or learn from it again. */
export async function forgetLesson(form: FormData): Promise<void> {
  const who = await requireUser();
  const { error } = await db().from("agent_lessons").update({ ignored: form.get("ignored") === "yes", corrected_by: who, corrected_at: new Date().toISOString() })
    .eq("id", Number(form.get("id")));
  if (error) throw new Error(error.message);
  back("learned");
}

/**
 * 👍 or "Not right" on an agent's story (components/story-card.tsx). It's a lesson for the agent that did the last
 * step: Margaret, the inbox secretary, reads its latest ones before every decision, and the weekly coach turns repeats into rules.
 */
export async function storyFeedback(form: FormData): Promise<void> {
  const who = await requireUser();
  const businessId = String(form.get("business") ?? "");
  const agent = clean(form.get("agent"), 60) || "all";
  const good = form.get("answer") === "yes";
  const why = clean(form.get("why"), 300);
  const story = clean(form.get("story"), 120);
  const { error } = await db().from("agent_lessons").insert({ business_id: businessId || null, kind: agent, answer: good ? "yes" : "no",
    question: clean(form.get("question"), 300), note: why || null, decided_by: who });
  if (error) throw new Error(error.message);
  if (businessId && story) {
    await db().from("activity").insert({ business_id: businessId, who, agent: who, story, state: "done",
      text: good ? "said this was right 👍" : `said this wasn't right${why ? `: ${why}` : ""}. The agents learn from it.` });
  } else if (businessId && !good) {
    // "Not right" on a note, a stage or a filed email: on the deal's history, with what it was about.
    await db().from("activity").insert({ business_id: businessId, who,
      text: `Not right: ${clean(form.get("question"), 160)}${why ? `. Why: ${why}` : ""}. The agents learn from it.` });
  }
  const { headers } = await import("next/headers");
  const from = (await headers()).get("referer");
  // Said in "what's wrong?" too: he's passing on the deal, whatever the agent did.
  const passed = businessId && !good && saysPass(why) ? await passDeal(businessId, why) : null;
  if (passed?.from) redirect(`${from ? new URL(from).pathname : "/"}?cheer=${passed.compose ? `pass&compose=${passed.compose}` : "passed"}`);
  redirect(from ? new URL(from).pathname + new URL(from).search : "/");
}
