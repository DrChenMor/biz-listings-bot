"use server";

import { redirect } from "next/navigation";
import { requireUser } from "./auth";
import { db } from "./db";
import { templates } from "./drafts";
import { logEvent } from "./log";
import { question, without, type WordingAsk } from "./wording";

/** Maia's open question about Tom's wording, if she has one. */
export async function wordingQuestion() {
  await requireUser();
  const { data } = await db().from("settings").select("key, value").like("key", "wording:%");
  if (!data?.some((r) => r.value.includes('"open"'))) return null;
  const all = await templates();
  return data.map((r) => question(r.key, r.value, all)).find(Boolean) ?? null;
}

/** Yes takes the words out of the emails she named; no leaves them. Either way it's a lesson, and she never asks again. */
export async function answerWording(form: FormData): Promise<void> {
  const who = await requireUser();
  const key = String(form.get("key"));
  const yes = form.get("answer") === "yes";
  const { data: row } = await db().from("settings").select("value").eq("key", key).like("key", "wording:%").maybeSingle();
  const all = await templates();
  const asked = row ? question(key, row.value, all) : null;
  if (!row || !asked) redirect("/");
  const at = new Date().toISOString();
  // Only the first answer counts: Tom and Chen see the same question.
  const { data: mine, error } = await db().from("settings").update({ value: JSON.stringify({ ...(JSON.parse(row.value) as WordingAsk), status: yes ? "yes" : "no", by: who, answered: at }), updated_by: who, updated_at: at })
    .eq("key", key).eq("value", row.value).select("key");
  if (error) throw new Error(error.message);
  if (!mine?.length) redirect("/");
  const names = asked.emails.map((e) => e.name).join(" and ");
  if (yes) {
    const { error: failed } = await db().from("templates").upsert(asked.emails.map((e) => ({ key: e.key, subject: all[e.key].subject, body: without(all[e.key].body, e.cut), updated_by: who, updated_at: at })));
    if (failed) {
      await db().from("settings").update({ value: row.value }).eq("key", key); // still open: nothing changed, so ask again
      throw new Error(failed.message);
    }
    await logEvent("action", `Took "${asked.words}" out of the ${names} email${asked.emails.length > 1 ? "s" : ""}`, null, who, "/templates");
  }
  await db().from("agent_lessons").insert({ business_id: null, kind: "wording", question: `Leave "${asked.words}" out of the ${names} email${asked.emails.length > 1 ? "s" : ""}?`, answer: yes ? "yes" : "no", decided_by: who });
  redirect("/?saved=1");
}
