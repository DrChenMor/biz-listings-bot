/**
 * Maia's question about words Tom keeps taking out of emails (bizbot/broker/wording.py finds them, this shows and answers
 * it). No imports, so the tests run it straight in Node.
 */
export type WordingAsk = { status: string; words: string; times: number; emails: { key: string; cut: string }[]; by?: string; answered?: string };
export type WordingQuestion = { key: string; words: string; times: number; emails: { key: string; name: string; alone: boolean; before: string; cut: string; after: string }[] };

const ALONE = "nda_done"; // the one email that goes to a broker without anyone reading it first

/** The words out of an email; the same email back when they're not in it any more. */
export const without = (body: string, cut: string): string => (cut ? body.replace(cut, () => "") : body);

/** What to ask, with the sentence as it is now; null when it's answered or no email has the words any more. */
export function question(key: string, value: string, emails: Record<string, { name: string; body: string }>): WordingQuestion | null {
  let ask: WordingAsk;
  try { ask = JSON.parse(value) as WordingAsk; } catch { return null; }
  if (ask?.status !== "open" || !Array.isArray(ask.emails)) return null;
  const still = ask.emails.flatMap(({ key: id, cut }) => {
    const body = emails[id]?.body ?? "";
    const at = cut ? body.indexOf(cut) : -1;
    if (at < 0) return [];
    return [{ key: id, name: emails[id].name, alone: id === ALONE, before: body.slice(0, at).split("\n").pop()!, cut, after: body.slice(at + cut.length).split("\n")[0] }];
  }).sort((a, b) => Number(b.alone) - Number(a.alone));
  return still.length ? { key, words: ask.words, times: ask.times, emails: still } : null;
}
