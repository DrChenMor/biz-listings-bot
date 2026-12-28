"use server";

import { redirect } from "next/navigation";
import { requireUser } from "./auth";
import { db } from "./db";
import { passDeal } from "./actions";
import { tidyWords } from "./feedback-key";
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
 * Thumbs up or down on something an agent did (components/feedback.tsx). It's a lesson for that agent: Margaret and the
 * reply writer read the latest ones before they decide, and the weekly coach turns repeats into rules for the others.
 * The tap saves it; the words, if any, come right after and complete the same lesson. Returns where to go next, if anywhere.
 */
export async function giveFeedback(said: { business: string; agent: string; item: string; story?: string; good: boolean; why: string | null; id?: number }): Promise<{ id?: number; go?: string | null }> {
  const who = await requireUser();
  const business = String(said.business ?? "") || null;
  const agent = tidyWords(said.agent, 60) || "all";
  const question = tidyWords(said.item);
  const why = tidyWords(said.why) || null;
  const good = said.good === true;
  const row = { answer: good ? "yes" : "no", note: why, decided_by: who };
  let id = Number(said.id) || 0;
  if (id) {
    const { data, error } = await db().from("agent_lessons").update(row).eq("id", id).eq("kind", agent).eq("question", question).select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) id = 0;
  }
  if (!id) {
    const { data, error } = await db().from("agent_lessons").insert({ business_id: business, kind: agent, question, ...row }).select("id").single();
    if (error) throw new Error(error.message);
    id = data.id as number;
  }
  const story = tidyWords(said.story, 120);
  if (business && story) {
    await db().from("activity").insert({ business_id: business, who, agent: who, story, state: "done",
      text: why ? `said ${good ? "what worked well" : "what wasn't right"}: ${why}` : good ? "said this was right 👍" : "said this wasn't right 👎" });
  } else if (business && why && !good) {
    // On a note, a stage or a filed email: on the deal's history, with what it was about.
    await db().from("activity").insert({ business_id: business, who, text: `Not right: ${question.slice(0, 160)}. Why: ${why}. The agents learn from it.` });
  }
  // "I want to pass" said here too: he's passing on the deal, whatever the agent did.
  const passed = business && why && !good && saysPass(why) ? await passDeal(business, why) : null;
  return { id, go: passed?.from ? `/?cheer=${passed.compose ? `pass&compose=${passed.compose}` : "passed"}` : null };
}
