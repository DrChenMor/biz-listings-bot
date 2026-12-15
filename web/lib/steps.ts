/**
 * The deal buttons: which one each stage shows, where it moves the business and which email it drafts. Also when a
 * follow-up is due, and how long businesses spend in each stage. No database here, so the tests run it straight in Node.
 */

/** to: the stage the button moves the business to. null: it stays put (Meet only asks for a meeting: the business
 * moves to First meet once a meeting is booked, from the deal card's meeting date or the tracker agent). */
export type Button = { label: string; template: string | null; to: string | null };

const BUTTONS: Record<string, Button> = {
  Shortlist: { label: "Interested", template: "interested", to: "Approached" },
  "Documents in": { label: "Meet", template: "meet", to: null },
  "First meet": { label: "Continue", template: "continue", to: "Deal analysis" },
  "Deal analysis": { label: "Bundle", template: null, to: "Deal bundle" },
  "Deal bundle": { label: "Pitch", template: "pitch", to: "Pitch / offer" },
};

export function buttonFor(stage: string): Button | null {
  return BUTTONS[stage] ?? null;
}

/** Follow-ups go out this many days after the approach; Archive is suggested from ARCHIVE_DAYS. */
export const FOLLOW_UP_DAYS = [5, 12, 20];
export const ARCHIVE_DAYS = 27;
const MIN_GAP_DAYS = 4;
const ARCHIVE_GAP_DAYS = 7;

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 864e5);

export type FollowUp =
  | { kind: "follow_up"; number: number; template: string; days: number }
  | { kind: "archive"; days: number };

/**
 * What's due for an approached business that hasn't moved on. Nothing when they replied after Tom's last email, when a
 * draft is already waiting, or when Tom followed up in the last few days. Dates are Perth days, YYYY-MM-DD.
 */
export function followUpDue(p: {
  approachedOn: string | null; lastFollowUpOn: string | null; followUpsSent: number; lastReplyOn: string | null;
  draftWaiting: boolean; today: string; noteOn?: string | null;
}): FollowUp | null {
  if (!p.approachedOn || p.draftWaiting) return null;
  // Tom's own note means he's on it: the next follow-up counts from there.
  if (p.noteOn && p.noteOn >= p.approachedOn && daysBetween(p.noteOn, p.today) < FOLLOW_UP_DAYS[0]) return null;
  const lastOut = [p.approachedOn, p.lastFollowUpOn].filter(Boolean).sort().pop() as string;
  if (p.lastReplyOn && p.lastReplyOn.slice(0, 10) >= lastOut) return null;
  const days = daysBetween(p.approachedOn, p.today);
  const sinceLast = daysBetween(lastOut, p.today);
  // A follow-up done by hand before the drafts existed still counts as one.
  const sent = Math.max(p.followUpsSent, p.lastFollowUpOn ? 1 : 0);
  if (sent >= FOLLOW_UP_DAYS.length) {
    return days >= ARCHIVE_DAYS && sinceLast >= ARCHIVE_GAP_DAYS ? { kind: "archive", days } : null;
  }
  if (days < FOLLOW_UP_DAYS[sent] || (p.lastFollowUpOn && sinceLast < MIN_GAP_DAYS)) return null;
  return { kind: "follow_up", number: sent + 1, template: `follow_up_${sent + 1}`, days };
}

/**
 * The median days businesses spent in each stage, from the "Moved to ..." notes in their history. Only stays that
 * have ended count, so a business sitting in a stage today doesn't pull the number down.
 */
export function stageTimes(events: { business_id: string; at: string; text: string }[]): Record<string, { median: number; count: number }> {
  const moves = new Map<string, { at: number; stage: string }[]>();
  for (const e of events) {
    const m = /^Moved to (.+)$/.exec(e.text);
    if (!m) continue;
    const list = moves.get(e.business_id) ?? [];
    list.push({ at: Date.parse(e.at), stage: m[1] });
    moves.set(e.business_id, list);
  }
  const stays = new Map<string, number[]>();
  for (const list of moves.values()) {
    list.sort((a, b) => a.at - b.at);
    for (let i = 0; i < list.length - 1; i++) {
      const days = (list[i + 1].at - list[i].at) / 864e5;
      stays.set(list[i].stage, [...(stays.get(list[i].stage) ?? []), days]);
    }
  }
  const out: Record<string, { median: number; count: number }> = {};
  for (const [stage, days] of stays) {
    const sorted = [...days].sort((a, b) => a - b);
    const mid = sorted.length / 2;
    const median = sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
    out[stage] = { median: Math.round(median * 10) / 10, count: sorted.length };
  }
  return out;
}
