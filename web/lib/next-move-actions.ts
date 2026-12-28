"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "./auth";
import { db } from "./db";
import { dealMoves, moveKey, readVotes, VOTES } from "./next-move-load";

/**
 * Chen's Right / Not right on a next move, while the task manager is on trial. Kept apart from the agents' lessons and
 * the deal's history on purpose: it's a note on the rules, so nothing on the desk reads it or acts on it.
 */
export async function judgeMove(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("business") ?? "");
  const answer = String(form.get("answer") ?? "");
  const deal = (await dealMoves()).find((d) => d.id === id);
  if (deal) {
    const votes = await readVotes();
    if (answer === "clear") delete votes[id];
    else votes[id] = { right: answer === "yes", why: String(form.get("why") ?? "").trim().slice(0, 300) || null, move: moveKey(deal.move), by: who, at: new Date().toISOString() };
    const { error } = await db().from("settings").upsert({ key: VOTES, value: JSON.stringify(votes), updated_by: who, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
  }
  revalidatePath("/next");
}
