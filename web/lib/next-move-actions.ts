"use server";

import { requireUser } from "./auth";
import { db } from "./db";
import { redirect } from "next/navigation";
import { dealMoves, moveKey, readVotes, SHOW_TOM, VOTES } from "./next-move-load";

/**
 * Thumbs up or down on a next move, while the task manager is on trial. Kept apart from the agents' lessons and the
 * deal's history on purpose: it's a note on the rules, so nothing on the desk acts on it.
 */
export async function judgeMove(id: string, good: boolean, why: string | null): Promise<void> {
  const who = await requireUser();
  const [deal] = await dealMoves(id);
  if (!deal) return;
  const votes = await readVotes();
  votes[id] = { right: good === true, why: String(why ?? "").trim().slice(0, 300) || null, move: moveKey(deal.move), by: who, at: new Date().toISOString() };
  const { error } = await db().from("settings").upsert({ key: VOTES, value: JSON.stringify(votes), updated_by: who, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Chen's switch: the next move's question on Tom's business pages, on or off. */
export async function showTomMoves(form: FormData): Promise<void> {
  const who = await requireUser();
  if (who !== "Chen") redirect("/");
  const { error } = await db().from("settings").upsert({ key: SHOW_TOM, value: form.get("show") === "yes" ? "true" : "false", updated_by: who, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  redirect("/next");
}
