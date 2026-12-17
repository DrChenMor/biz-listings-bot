import { PASSED } from "./stages";

/** One colour per stage, so a stage reads at a glance everywhere: Pipeline, the dashboard tiles, the to-do list. */
const TONES: Record<string, string> = {
  Shortlist: "#8a84a3", Approached: "#6c47ff", "NDA signed": "#c026d3", "Documents in": "#2f7bea", "First meet": "#0fa58a",
  "Deal analysis": "#e67a22", "Deal bundle": "#e0407a", "Pitch / offer": "#c99700", "Term sheet": "#0891b2", "Due diligence": "#3459d4",
  "Deal re-work": "#a0522d", "Deal closed": "#17863f", Completion: "#0d5f30", [PASSED]: "#9a94ad", Archived: "#9a94ad",
};
export const tone = (stage: string | null | undefined) => TONES[stage ?? ""] ?? "#6c47ff";

/** What each stage means, in one plain line, for the ⓘ next to it (Tom, 17 Dec: "with i to elaborate"). */
export const STAGE_MEANING: Record<string, string> = {
  Shortlist: "Picked out to look at. No one has written to the broker yet.",
  Approached: "We've written to the broker and are waiting to hear back, or for the NDA.",
  "NDA signed": "The NDA is signed. Waiting for the broker to send the documents (IM, financials).",
  "Documents in": "The broker's documents are here. The agents read them and write a review.",
  "First meet": "A meeting with the owner is booked, or has happened.",
  "Deal analysis": "Going through the numbers in detail to decide if it's worth an offer.",
  "Deal bundle": "Putting the deal together: structure, funding and the pack for the offer.",
  "Pitch / offer": "The offer is being pitched to the owner.",
  "Term sheet": "Terms agreed in principle and being written up.",
  "Due diligence": "Checking everything before signing: accounts, lease, staff, legal.",
  "Deal re-work": "Something changed in due diligence. Reworking the terms.",
  "Deal closed": "Contracts signed.",
  Completion: "Settled and handed over.",
  [PASSED]: "We passed on it, or it's no longer for sale.",
  Archived: "Put away. Not shown in the pipeline.",
};
