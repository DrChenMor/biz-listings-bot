/**
 * "What happened?": what Tom did on a deal, in one tap and a few words. A tick alone says a task is finished, not how it
 * went, so the desk used to guess (31 Dec 2026: he left a message, ticked the call, and the desk wrote that a meeting
 * was scheduled). Each answer becomes the deal's note and, when nobody answered, the day it comes back. Pure, for the tests.
 */
import { holidays } from "./meeting-times.ts";
import { addDays } from "./agenda-rules.ts";
import { phoneOne } from "./phone.ts";
import { shortDay, weekday } from "./schedule.ts";

export type Outcome = "no_answer" | "message" | "spoke" | "wrong_number" | "note";
/** hint: what the words box asks for. days: working days until it comes back, or null for no reminder. */
export const OUTCOMES: { key: Outcome; label: string; hint: string; days: number | null }[] = [
  { key: "no_answer", label: "No answer", hint: "Anything to add? (optional)", days: 1 },
  { key: "message", label: "Left a message", hint: "Anything to add? (optional)", days: 2 },
  { key: "spoke", label: "Spoke to them", hint: "What did they say?", days: null },
  { key: "wrong_number", label: "Wrong number", hint: "Anything to add? (optional)", days: 1 },
  { key: "note", label: "Something else", hint: "What happened? e.g. sent the form on their website", days: null },
];
export const outcomeOf = (key: string) => OUTCOMES.find((o) => o.key === key) ?? null;
/** These come back: nobody was reached, so the job isn't finished. */
export const comesBackAfter = (o: Outcome) => o === "no_answer" || o === "message" || o === "wrong_number";
/** These need his words: without them there's nothing to write down. */
export const needsWords = (o: Outcome) => o === "spoke" || o === "note";

const CALL = /^\s*(?:call|ring|phone|contact)\b/i;
export const isCall = (title: string) => CALL.test(title);

/** The jobs that end in more than one way, so a bare tick would leave the desk guessing. */
export const asksOutcome = (title: string) => isCall(title) || /^\s*(?:follow up with|check on|reach|chase|speak to|talk to)\b/i.test(title);

/** That many working days from a day: a reminder never lands on a weekend. */
export function workdays(from: string, n: number): string {
  let day = from;
  for (let left = n; left > 0;) { day = addDays(day, 1); if (weekday(day) < 5 && !holidays(Number(day.slice(0, 4))).has(day)) left--; }
  return day;
}

/** The day it comes back unless he picks another. */
export function usualDay(o: Outcome, today: string): string | null {
  const days = outcomeOf(o)?.days ?? null;
  return days === null ? null : workdays(today, days);
}

/** Who a call task is about: "Call Jo Smith (BR) at 0400 000 000: the lease" is Jo Smith. */
export function personIn(title: string): string | null {
  if (!isCall(title)) return null;
  const rest = title.replace(CALL, "").replace(/^\s*(?:the\s+)?(?:broker|BR)\s*\(([^)\d]+)\)/i, " $1").replace(/\(\s*BR\s*\)|\bBR\b/gi, " ");
  const name = rest.split(/\s+(?:at|on)\s+(?=[\d(+])|\s+(?:to|about|regarding|for|and)\s+|:|,|\s-\s|\s*\(?\+?\d{2}/i)[0].replace(/[()]/g, "").replace(/\s+/g, " ").trim();
  return name && name.length <= 60 ? name : null;
}

/** The first whole phone number in the text, in the desk's own format. */
export function numberIn(text: string): string | null {
  for (const m of text.matchAll(/\+?\(?\d[\d ()-]{6,16}\d/g)) { const n = phoneOne(m[0]); if (n) return n; }
  return null;
}
/** One number, however it's written. */
export const digits = (n: string | null | undefined) => (n ?? "").replace(/\D/g, "").slice(-9);

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const end = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** The deal's note, in plain words, at most 200 letters. */
export function noteLine(p: { outcome: Outcome; who: string; number: string | null; words: string; day: string | null }): string {
  const words = clean(p.words);
  const first = { no_answer: `Called ${p.who}, no answer`, message: `Called ${p.who}, left a message`, spoke: `Spoke to ${p.who}`,
    wrong_number: p.number ? `${p.number} doesn't work for ${p.who}` : `The number for ${p.who} doesn't work`, note: "" }[p.outcome];
  const said = !first ? words : p.outcome === "spoke" && words ? `${first}: ${words}` : words ? `${first}. ${words[0].toUpperCase()}${words.slice(1)}` : first;
  const next = p.day ? ` ${{ no_answer: "Trying again", message: "Trying again", wrong_number: "Back to it", spoke: "Following up", note: "Back to it" }[p.outcome]} ${shortDay(p.day)}` : "";
  const room = 200 - next.length - 1;
  const main = said.length > room ? `${said.slice(0, room - 3).trimEnd()}...` : said;
  return next ? `${end(main)}${next}` : main;
}

/** The task that comes back on the day. The same call stays the same call; a dead number is never asked for again. */
export function comingTitle(p: { outcome: Outcome; title: string | null; who: string; number: string | null }): string {
  if (p.outcome === "wrong_number") return `Reach ${p.who} another way${p.number ? `: ${p.number} doesn't work` : ""}`;
  if (p.outcome === "spoke") return `Follow up with ${p.who}`;
  if (p.title && (p.outcome === "note" || isCall(p.title))) return p.title;
  return p.outcome === "note" ? `Check on ${p.who}` : `Call ${p.who} again`;
}

/** He typed that a number is dead, in any box. */
export const saysDeadNumber = (words: string) =>
  /\b(?:number(?! of)|phone|mobile)\b[^.]{0,30}\b(?:not work|n[o']t work|isn'?t work|doesn'?t work|does not work|wrong|disconnected|dead|not connected)|\b(?:wrong|dead|disconnected) (?:phone )?number\b/i.test(words);

export const DEAD_NUMBERS = "dead_numbers";
export type DeadNumbers = Record<string, { number: string; by: string; at: string }>;
export function readDead(value: string | null | undefined): DeadNumbers {
  try { const v = JSON.parse(value ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
