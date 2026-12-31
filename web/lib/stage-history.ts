/** Each business's stages over time, from its history, for how long it has been where it is. Server only. */
import { db, PASSED, STAGES, today } from "./db";
import { type Span, stageSpans } from "./schedule";

export async function stageHistory(rows: { business_id: string; stage: string; approached_on?: string | null }[]): Promise<Map<string, Span[]>> {
  const ids = rows.map((r) => r.business_id);
  if (!ids.length) return new Map();
  const [{ data: moves }, { data: dates }] = await Promise.all([
    db().from("activity").select("business_id, at, text").in("business_id", ids)
      .or("text.like.Moved to %,text.like.Moved back to %,text.like.Moved it to %,text.like.Moved the deal to %,text.like.The tracker moved this to %,text.like.Interested: added to the Shortlist%")
      .order("at", { ascending: false }).limit(1000), // the newest: with more than that, the oldest bars start later
    db().from("tracking").select("business_id, approached_on").in("business_id", ids),
  ]);
  const on = today(), stages = [...STAGES, PASSED];
  return new Map(rows.map((r) => [r.business_id, stageSpans({
    history: (moves ?? []).filter((m) => m.business_id === r.business_id), stage: r.stage, today: on, stages,
    approachedOn: (dates ?? []).find((d) => d.business_id === r.business_id)?.approached_on ?? null,
  })]));
}
