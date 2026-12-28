/**
 * Deals Tom already said he's passing on that are still on his list: read from the deals' own history, so nothing he
 * typed before the desk understood "pass" stays lost. Pure, so the tests can run it.
 */
import { saysPass } from "./passing.ts";

export type HistoryRow = { business_id: string; who: string; text: string; at: string };
export type SaidPass = { id: string; words: string; at: string; who: string };

/** Written when Tom or Chen keeps a deal the tidy-up asked about: his latest word, so it isn't asked again. */
export const KEEPING = "Keeping it: still working on this one";

// The desk's own lines in his name. His words, when a line has any, come out below.
const DESKS = /^(?:Done|Not needed|Skipped|Undid|Undo|Said yes|Said no|Moved |Pass and |Pressed |Passed, |Passed on |Not for us$|Marked |Not right|Interested|Archived|Restored|Followed up|Planned |Took |Asked |Added |Cleared |Queued |First meeting |Saved |Linked |Made |said )/;
// He carried on with it after that, so the pass no longer stands.
const CARRIED_ON = /^(?:Moved to (?!Passed)|Let's meet the owner|Build the deal bundle|Ask for more first|First meeting on|Interested|Keeping it)/;

/** What Tom typed, out of a history line. Null for a line with none of his words. */
export function hisWords(text: string): string | null {
  const no = /^Said no: .*? \(([^()]+)\)$/s.exec(text);
  if (no) return no[1];
  const why = /\. Why: (.+?)(?:\. The agents learn from it\.)?$/s.exec(text);
  if (why) return why[1];
  const typed = /^(?:Added to the Actions box|Status|Next step): (.+)$/s.exec(text);
  if (typed) return typed[1];
  return DESKS.test(text) ? null : text;
}

/** The newest time Tom (or Chen) said pass on each deal, unless he carried on with it since. */
export function saidPass(rows: HistoryRow[]): SaidPass[] {
  const found = new Map<string, SaidPass | null>();
  for (const r of [...rows].sort((a, b) => b.at.localeCompare(a.at))) {
    if (found.has(r.business_id) || !["Tom", "Chen"].includes(r.who)) continue;
    if (CARRIED_ON.test(r.text)) { found.set(r.business_id, null); continue; }
    const words = hisWords(r.text);
    if (words && saysPass(words)) found.set(r.business_id, { id: r.business_id, words, at: r.at, who: r.who });
  }
  return [...found.values()].filter((f): f is SaidPass => Boolean(f)).sort((a, b) => b.at.localeCompare(a.at));
}
