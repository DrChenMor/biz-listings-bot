/**
 * Tom said he's passing: understood by rule, never by AI, so it can't be missed or guessed (28 Dec 2026: he wrote "I want
 * to pass on this business" when he said no to an email, and the deal stayed where it was).
 *
 * The words are in passing.json, shared with the agents (bizbot/broker/passing.py reads them the same way). A question, an
 * "if", someone else passing, or passing something on to a person doesn't count: then nothing moves by itself.
 */
import WORDS from "./passing.json" with { type: "json" };

const [skip, split, not, other, notHebrew] = [WORDS.skip_sentence, WORDS.split, WORDS.not_passing, WORDS.someone_else, WORDS.not_passing_hebrew].map((p) => new RegExp(p));
const passing = WORDS.passing.map((p) => new RegExp(p));

/** Tom's own words say he's passing on the business. */
export function saysPass(text: string | null | undefined): boolean {
  const plain = (text ?? "").toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ").trim();
  for (const sentence of plain.match(/[^.!?\n]+[.!?]*/g) ?? []) {
    if (sentence.includes("?") || skip.test(sentence)) continue;
    for (const raw of sentence.split(split)) {
      const part = raw.replace(/^[ .!"']+|[ .!"']+$/g, "");
      if (!part || not.test(part) || other.test(part) || notHebrew.test(part)) continue;
      if (passing.some((p) => p.test(part))) return true;
    }
  }
  return false;
}
