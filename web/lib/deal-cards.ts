/**
 * The Dashboard's small cards, one a business: who has it now, and the one line on the closed card. Only from facts on
 * the desk (a task on his list, an enquiry in the queue, an agent's own "working" step): it never pretends someone is
 * working. Pure, so the tests can run it.
 */
import type { Move } from "./next-move.ts";

export type Group = "you" | "agents" | "waiting";
export type CardFacts = {
  tasks: string[];                                             // titles of the tasks on Tom's list, first one first
  move: Pick<Move, "text" | "whose" | "until" | "late"> | null; // only when this person sees the questions
  /** A task he gave the agents less than a day ago. After that it's his again, so none gets stuck. */
  given?: string | null;
  enquiry: { status: string; follow_ups: number | null } | null;
  working: { agent: string; text: string; at: string } | null;  // the newest step an agent left open
  waitingOn: string | null;                                     // the tracker's: tom, broker, seller, nobody
  where: string | null; note: string | null; stage: string;
  /** What he planned for a later day, when nothing else is his now. */
  planned?: { day: string; title: string } | null;
  /** The day a business that waits for someone else comes back to Tom, in words. */
  back?: string | null;
};
/** part: under Waiting, whether someone else has it, he put it off himself, or nothing is planned. */
/** Whether the agents still have a task he gave them. */
export const agentsHave = (holder: string | undefined, at: string, now: number) => holder === "agents" && now - Date.parse(at) < 24 * 3600_000;
export type CardFace = { group: Group; who: string; live: boolean; line: string; part?: "them" | "later" | "none" };

const WORKING_FOR = 45 * 60_000; // an agent's open step older than this isn't happening any more
const first = (s: string) => s.replace(/\s+/g, " ").replace(/ Tom next: .*$/, "").trim().replace(/^(.{20,}?[.!?])\s.*$/s, "$1");

export function cardFace(f: CardFacts, now: number): CardFace {
  const stands = first(f.where || f.note || "") || `At ${f.stage}`;
  const busy = f.working && now - Date.parse(f.working.at) < WORKING_FOR ? f.working : null;
  if (f.enquiry?.status === "Sending") return { group: f.tasks.length ? "you" : "agents", who: "Sender", live: true, line: f.tasks[0] ?? "Filling in the enquiry form now" };
  if (f.tasks.length) return { group: "you", who: busy ? busy.agent : "You", live: Boolean(busy), line: f.tasks[0] };
  if (busy) return { group: "agents", who: busy.agent, live: true, line: first(busy.text) };
  if (f.enquiry?.status === "Queued") return { group: "agents", who: "Sender", live: false, line: f.enquiry.follow_ups ? `Follow-up ${f.enquiry.follow_ups} is in the queue` : "The first enquiry is in the queue" };
  if (f.given) return { group: "agents", who: "Agents", live: false, line: f.given };
  if (f.planned) return { group: "waiting", who: `You, ${f.planned.day}`, live: false, line: f.planned.title, part: "later" };
  if (f.move) {
    if (f.move.whose === "tom" && !f.move.until) return { group: "you", who: "You", live: false, line: f.move.text };
    if (f.move.whose === "agent") return { group: "agents", who: "Agents", live: false, line: f.move.text };
    return { group: "waiting", who: f.move.whose === "tom" ? (f.back ? `You, ${f.back}` : "You, later") : `${f.waitingOn === "seller" ? "The seller" : "The broker"}${f.back ? ` until ${f.back}` : ""}`, live: false, line: f.move.text, part: f.move.whose === "tom" ? "later" : "them" };
  }
  if (f.waitingOn === "broker" || f.waitingOn === "seller") return { group: "waiting", who: `The ${f.waitingOn}`, live: false, line: stands, part: "them" };
  return { group: "waiting", who: "Nothing planned", live: false, line: stands, part: "none" };
}
