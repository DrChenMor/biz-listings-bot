"use server";

import { redirect } from "next/navigation";
import { requireUser } from "./auth";
import { db, link } from "./db";
import { startWorkflow } from "./github";
import { logEvent } from "./log";
import { SHEETS } from "./worksheets";

type Debrief = { analysis?: Record<string, { value: string; source: string }>; deal_notes?: string };

/** Tom's notes from a meeting: saved, and the agents' run starts so the after-meeting agent writes the debrief. */
export async function saveMeetingNotes(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const notes = String(form.get("notes") ?? "").replace(/\r\n/g, "\n").trim().slice(0, 60000);
  const metOn = /^\d{4}-\d{2}-\d{2}$/.test(String(form.get("met_on"))) ? String(form.get("met_on")) : null;
  if (notes) {
    const { error } = await db().from("meeting_notes").insert({ business_id: id, notes, met_on: metOn, added_by: who });
    if (error) throw new Error(error.message);
    await db().from("activity").insert({ business_id: id, who, text: `Added notes from the meeting${metOn ? ` on ${metOn}` : ""}` });
    await db().from("actions").update({ status: "done", decided_by: who, decided_at: new Date().toISOString() })
      .eq("business_id", id).like("key", "meeting_notes%").eq("status", "open");
    const started = await startWorkflow("agent-replies.yml");
    if (started.problem) await logEvent("error", `Couldn't start the after-meeting agent: ${started.problem}`, id, who, link(id));
  }
  redirect(`${link(id)}?saved=1#meeting`);
}

/** The debrief's figures into the Deal Analysis worksheet: only the boxes that are still empty, with the source noted. */
export async function applyDebrief(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const { data: d } = await db().from("debriefs").select("summary").eq("business_id", id).maybeSingle();
  const summary = (d?.summary ?? {}) as Debrief;
  const { data: sheet } = await db().from("worksheets").select("data").eq("business_id", id).eq("kind", "analysis").maybeSingle();
  const data = { ...((sheet?.data ?? {}) as Record<string, string>) };
  const fields = SHEETS.analysis.sections.flatMap((s) => s.fields);
  let filled = 0;
  for (const [key, row] of Object.entries(summary.analysis ?? {})) {
    const field = fields.find((f) => f.key === key);
    // The worksheet works out the ask multiple itself.
    if (!field || field.type !== "row" || key === "ask_multiple") continue;
    const from = row.source ? `from ${row.source}, by the after-meeting agent` : "by the after-meeting agent";
    const note = from[0].toUpperCase() + from.slice(1);
    if (field.money) {
      const amount = Number(String(row.value).replace(/[^0-9.]/g, ""));
      if (!String(data[`${key}.value`] ?? "").trim() && amount) {
        data[`${key}.value`] = String(Math.round(amount));
        if (!String(data[`${key}.notes`] ?? "").trim()) data[`${key}.notes`] = note;
        filled++;
      }
    } else if (!String(data[`${key}.notes`] ?? "").trim()) {
      data[`${key}.notes`] = `${row.value} (${from})`;
      filled++;
    }
  }
  if (summary.deal_notes && !String(data.notes ?? "").trim()) {
    data.notes = summary.deal_notes;
    filled++;
  }
  const { error } = await db().from("worksheets").upsert({ business_id: id, kind: "analysis", data, updated_by: who, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  await db().from("debriefs").update({ applied_at: new Date().toISOString(), applied_by: who }).eq("business_id", id);
  await db().from("activity").insert({ business_id: id, who, text: `Put ${filled} of the after-meeting agent's figures into the Deal Analysis` });
  redirect(`${link(id)}?saved=1#meeting`);
}
