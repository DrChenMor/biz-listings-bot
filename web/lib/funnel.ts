/**
 * Where the broker agent stands on a deal, as six steps: asked, sent, replied, NDA, documents, read. Pure: the page
 * loads the rows and this decides each step's state, so the tests can check every case. Imports nothing.
 */
export type StepState = "done" | "now" | "todo" | "problem";
export type Step = { key: string; label: string; state: StepState; tip: string; at: string | null };

export type FunnelInput = {
  enquiry: { status: string; detail: string | null; asked_by: string | null; requested_at: string; sent_at: string | null } | null;
  replies: { at: string; kind: string | null; summary: string | null; sender: string | null }[];
  stage: string | null;
  evaluatedAt: string | null;
};

// Pipeline stages from NDA signed on, in order: a deal moved on by hand counts as past the agent's steps.
const LATER = ["NDA signed", "Documents in", "First meet", "Deal analysis", "Deal bundle", "Pitch / offer", "Term sheet",
  "Due diligence", "Deal re-work", "Deal closed", "Completion"];
const past = (stage: string | null, from: string) => !!stage && LATER.indexOf(stage) >= LATER.indexOf(from);

/** Today's boxes: what the deals at each step are waiting on, in order. */
export const BUCKETS = [
  { key: "sent", label: "To send" }, { key: "replied", label: "Awaiting reply" }, { key: "nda", label: "NDA to sign" },
  { key: "docs", label: "Awaiting documents" }, { key: "read", label: "To read" }, { key: "done", label: "Done" },
];

/** Which of Today's boxes a deal goes in. */
export function bucket(steps: Step[]): string {
  const at = current(steps);
  return at.state === "done" ? "done" : at.key === "asked" ? "sent" : at.key;
}

export function funnel({ enquiry, replies, stage, evaluatedAt }: FunnelInput): Step[] {
  const e = enquiry;
  const status = e?.status ?? "";
  const trouble = status === "Needs you" || status === "Stopped";
  const firstReply = replies[0] ?? null;
  const nda = replies.find((r) => r.kind === "nda") ?? null;
  const docs = replies.find((r) => r.kind === "documents") ?? null;
  const sent = !!e?.sent_at;
  const replied = !!firstReply || ["Replied", "NDA to sign", "Documents in", "Evaluated", "Closed"].includes(status) || past(stage, "NDA signed");
  const ndaDone = past(stage, "NDA signed") || status === "NDA returned";
  const docsDone = past(stage, "Documents in") || status === "Documents in" || !!docs || status === "Evaluated";
  const read = !!evaluatedAt || status === "Evaluated";

  const steps: Step[] = [
    { key: "asked", label: "Asked", at: e?.requested_at ?? null, state: e ? "done" : "todo",
      tip: e ? `Asked by ${e.asked_by ?? "someone"}` : "Not started. Press Send first enquiry to start the agent." },
    { key: "sent", label: "Enquiry sent", at: e?.sent_at ?? null,
      state: sent ? "done" : !e ? "todo" : trouble ? "problem" : "now",
      tip: sent ? e?.detail ?? "Sent through the listing's form." : !e ? "Waits for the first step."
        : trouble ? e.detail ?? "Needs you." : status === "Sending" ? "Sending now." : "Queued: goes out on the agent's next run." },
    { key: "replied", label: "Broker replied", at: firstReply?.at ?? null,
      state: replied ? "done" : sent ? "now" : "todo",
      tip: firstReply ? `${firstReply.sender ?? "The broker"}: ${firstReply.summary ?? "replied"}` : sent ? "Waiting for the broker to reply." : "Waits for the enquiry." },
    { key: "nda", label: "NDA", at: nda?.at ?? null,
      state: ndaDone ? "done" : nda ? "now" : docsDone ? "done" : "todo",
      tip: ndaDone ? "Signed." : nda ? `To sign: ${nda.summary ?? "the broker sent an NDA"}` : docsDone ? "None needed: documents came without one." : "If the broker sends one, it shows here." },
    { key: "docs", label: "Documents", at: docs?.at ?? null,
      state: docsDone ? "done" : replied && (!nda || ndaDone) ? "now" : "todo",
      tip: docs ? docs.summary ?? "Documents arrived." : docsDone ? "Documents are in." : replied ? "Waiting for the Information Memorandum and figures." : "Waits for a reply." },
    { key: "read", label: "Read", at: evaluatedAt,
      state: read ? "done" : docsDone ? "now" : "todo",
      tip: read ? "Documents read and scored. See the Evaluation." : docsDone ? "Ready to be read." : "After the documents arrive." },
  ];
  // A closed enquiry (the business is gone or not for us) leaves nothing to wait for.
  if (status === "Closed") for (const s of steps) if (s.state === "now") { s.state = "todo"; s.tip = e?.detail ?? "Closed."; }
  return steps;
}

/** The step a deal is at: the first one not done, or the last when all are. */
export function current(steps: Step[]): Step {
  return steps.find((s) => s.state === "problem") ?? steps.find((s) => s.state === "now") ?? steps.find((s) => s.state === "todo") ?? steps[steps.length - 1];
}

/** True while something is moving on its own, so the page should check again soon. */
export function busy(status: string | undefined): boolean {
  return status === "Queued" || status === "Sending";
}
