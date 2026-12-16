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

// Pictures that are never the deal's: signatures, logos, social icons, pasted screenshots (Tom's note, 16 Dec: the
// Rockingham and Talkabout folders filled with logos and screenshots).
const JUNK_PICTURE = /^(image\d*|outlook|screenshot|screen shot|logo|signature|sig|banner|icon|facebook|instagram|linkedin|twitter|youtube|whatsapp|tiktok|img_\d+)\b|logo|signature|screenshot/i;

/** A file worth keeping with the deal: not a calendar invite or a vCard, and a picture only when it's a real photo. */
export function isDocument(name: string, type: string, size: number): boolean {
  if (/\.(ics|vcs|vcf)$/i.test(name) || /calendar|vcard/i.test(type)) return false;
  if (/^image\//i.test(type) || /\.(png|jpe?g|gif|bmp|webp|heic)$/i.test(name)) return size >= 150_000 && !JUNK_PICTURE.test(name);
  return true;
}

/**
 * A file that names another listing's number ("36635 Price Change 30K.jpg" in a Rockingham email) belongs to that
 * listing, not this deal. The deal's own numbers come from its listing title and id.
 */
export function namesOtherListing(name: string, dealText: string): string | null {
  const own = new Set(dealText.match(/\b\d{5,8}\b/g) ?? []);
  const found = (name.match(/\b\d{5,6}\b/g) ?? []).filter((n) => !own.has(n));
  return found[0] ?? null;
}
