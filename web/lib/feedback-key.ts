/** One thumbs up or down belongs to one thing an agent did: the deal, the agent, and what exactly it was about. Pure. */
export const tidyWords = (text: unknown, max = 300) => String(text ?? "").replace(/\s+/g, " ").replace(/[—–]/g, ",").trim().slice(0, max);
export const feedbackKey = (business: string | null, agent: string, item: string | null) => `${business ?? ""}|${agent}|${tidyWords(item)}`;

export type Said = { id?: number; good: boolean; why: string | null };
type Lesson = { id: number; business_id: string | null; kind: string; question: string | null; answer: string; note: string | null };

/** The newest answer on each thing. Rows come newest first. */
export function newestSaid(rows: Lesson[]): Record<string, Said> {
  const out: Record<string, Said> = {};
  for (const r of rows) {
    const key = feedbackKey(r.business_id, r.kind, r.question);
    if (!(key in out)) out[key] = { id: r.id, good: r.answer === "yes", why: r.note };
  }
  return out;
}
