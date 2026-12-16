/** The inbox agent's Gmail decision, kept apart from Google and the database so it can be tested on its own. */
export type InboxPlan = { skip?: boolean; needs_tom?: boolean; note?: string; about?: string } | null;

export const PLAN_WAIT_HOURS = 3; // no plan from the secretary by then (the AI was down): the plain rule decides

/**
 * What to do with an email in Gmail:
 *  wait  the secretary hasn't decided yet
 *  skip  not this deal's email, or nothing to do
 *  keep  Tom needs it: labelled under the deal and "Needs you", left in the inbox
 *  move  the agents have it: labelled under the deal, out of the inbox
 */
export function gmailMove(d: { plan: InboxPlan; checked: string | null; asks: number; drafts: number; hoursSince: number }): "wait" | "skip" | "keep" | "move" {
  if (d.checked === "other" || d.checked === "none" || d.plan?.skip) return "skip";
  if (!d.plan) {
    if (d.hoursSince < PLAN_WAIT_HOURS || !d.checked) return "wait";
    return d.asks || d.drafts ? "keep" : "move";
  }
  // Something on the desk waiting on Tom since this email keeps it in front of him, whatever the plan says.
  return d.plan.needs_tom || d.asks || d.drafts ? "keep" : "move";
}

/** A file worth keeping with the deal: not a calendar invite, a vCard, or a signature image under 40 KB. */
export function isDocument(name: string, type: string, size: number): boolean {
  if (/\.(ics|vcs|vcf)$/i.test(name) || /calendar|vcard/i.test(type)) return false;
  return !(/^image\//i.test(type) && size < 40_000);
}
