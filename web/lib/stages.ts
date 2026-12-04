/**
 * The deal flow, in order. Passed sits outside it. This file imports nothing, so the tests can load it straight in
 * Node; db.ts passes it on to the rest of the website.
 */
export const STAGES = ["Shortlist", "Approached", "NDA signed", "Documents in", "First meet", "Deal analysis", "Deal bundle",
  "Pitch / offer", "Term sheet", "Due diligence", "Deal re-work", "Deal closed", "Completion"];
export const PASSED = "Passed";

/** Where Move on takes a business. Due diligence that goes well closes the deal; a re-worked deal is pitched again. */
export const NEXT_STAGE: Record<string, string> = Object.fromEntries(STAGES.slice(0, -1).map((stage, i) => [stage, STAGES[i + 1]]));
NEXT_STAGE["Due diligence"] = "Deal closed";
NEXT_STAGE["Deal re-work"] = "Pitch / offer";
