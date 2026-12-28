/** The thumbs already given, so each one shows small and quiet next time. Server only. */
import { db } from "./db";
import { newestSaid, type Said } from "./feedback-key";

export async function saidBefore(): Promise<Record<string, Said>> {
  try {
    const { data } = await db().from("agent_lessons").select("id, business_id, kind, question, answer, note").in("answer", ["yes", "no"])
      .not("kind", "in", "(reply,continue)").gte("at", new Date(Date.now() - 60 * 864e5).toISOString()).order("at", { ascending: false }).limit(500);
    return newestSaid(data ?? []);
  } catch {
    return {}; // the page matters more than remembering a thumb
  }
}
