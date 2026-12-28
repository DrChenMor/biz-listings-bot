/** Which buttons a next move shows on the business page, and what each one does. Pure, so the tests can run it. */
import type { Move } from "./next-move.ts";

/**
 * decide: the meet / ask / bundle / pass choice (decideDeal). stage: the stage's own button (pressButton).
 * go: a box further down the page. do: a small step of its own (answerMove).
 */
export type MoveButton = { label: string; how: "decide" | "stage" | "go" | "do"; value: string };

/** Moves whose task card, when it's on the list, already has the right buttons: the question isn't asked twice. */
const ON_THE_CARD = ["approve_email", "nda", "read_send", "not_available", "send_form", "download", "notes", "job", "follow_up", "reply", "review"];
export const onTheCard = (move: Move, tasks: number, deciding: boolean) =>
  tasks > 0 && ON_THE_CARD.includes(move.state) && (move.state !== "review" || deciding);

const DECIDE: Record<string, MoveButton> = {
  meet: { label: "Meet the owner", how: "decide", value: "meet" },
  bundle: { label: "Build the bundle", how: "decide", value: "bundle" },
  ask: { label: "Ask for more", how: "decide", value: "more" },
  pass: { label: "Pass", how: "decide", value: "pass" },
};
const DO: Record<string, MoveButton> = {
  ask: DECIDE.ask,
  pass: { label: "Pass", how: "do", value: "pass" },
  keep: { label: "Keep it", how: "do", value: "keep" },
  nudge: { label: "Send a reminder", how: "do", value: "nudge" },
  write: { label: "Write to them", how: "do", value: "write" },
  // Accepting or countering an offer is his own words for now, so both start the same email.
  accept: { label: "Write to them", how: "do", value: "write" },
  counter: { label: "Write to them", how: "do", value: "write" },
  called: { label: "I called them", how: "do", value: "called" },
  sent: { label: "I sent it", how: "do", value: "sent" },
  done: { label: "Done", how: "do", value: "done" },
  in_folder: { label: "It's ready", how: "do", value: "bundle_ready" },
  uploaded: { label: "Add the files", how: "go", value: "files" },
  upload: { label: "Add the file", how: "go", value: "files" },
  notes: { label: "Add your notes", how: "go", value: "meeting" },
  interested: { label: "Interested", how: "stage", value: "Shortlist" },
  pitch: { label: "Pitch it", how: "stage", value: "Deal bundle" },
};

export function moveButtons(move: Move): MoveButton[] {
  const deciding = move.answers.some((a) => a.key === "meet" || a.key === "bundle");
  const out: MoveButton[] = [];
  for (const a of move.answers) {
    let b: MoveButton | undefined = (deciding ? DECIDE[a.key] : undefined) ?? DO[a.key];
    if (move.state === "own_step" && a.key === "done" && !move.until && /^What's the next step/.test(move.text)) b = { label: "Set the next step", how: "go", value: "stage" };
    const follow = move.state === "follow_up" && a.key === "send" ? /^Follow-up ([123])\b/.exec(move.text)?.[1] : null;
    if (follow) b = { label: "Send follow-up", how: "do", value: `follow_up_${follow}` };
    if (b && !out.some((o) => o.how === b.how && o.value === b.value)) out.push(b);
  }
  // Whoever's move it is, he can always pass.
  if (!out.some((b) => b.value === "pass")) out.push(DO.pass);
  return out;
}
