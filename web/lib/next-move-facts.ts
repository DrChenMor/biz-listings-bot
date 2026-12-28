/** Turns the desk's rows into the facts the next move is worked out from (next-move.ts). Pure: no database here. */
import type { Facts, Mail, Task } from "./next-move.ts";
import type { HistoryRow } from "./said-pass.ts";
import type { DraftRow } from "./waiting.ts";

type Row = Record<string, unknown> & { business_id: string };
export type DeskRows = {
  tracking: Row[]; businesses: (Record<string, unknown> & { id: string })[]; mail: Mail[]; actions: Task[]; drafts: DraftRow[];
  enquiries: Row[]; evaluations: Row[]; worksheets: Row[]; activity: HistoryRow[];
};
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function byDeal<T extends { business_id: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(r.business_id, [...(out.get(r.business_id) ?? []), r]);
  return out;
}

export function toFacts(rows: DeskRows, agentSites: string[]): Facts[] {
  const business = new Map(rows.businesses.map((b) => [b.id, b]));
  const [mail, tasks, drafts, enquiries, reviews, sheets, history] = [byDeal(rows.mail), byDeal(rows.actions), byDeal(rows.drafts), byDeal(rows.enquiries),
    byDeal(rows.evaluations), byDeal(rows.worksheets), byDeal(rows.activity)];
  return rows.tracking.map((t) => {
    const id = t.business_id;
    const b = business.get(id) ?? { id };
    const review = reviews.get(id)?.[0];
    return {
      id, name: text(t.display_name) ?? text(b.name) ?? id, stage: String(t.stage), seller: text(b.seller)?.split("/")[0].trim() ?? null,
      approachedOn: text(t.approached_on), followedUpOn: text(t.followed_up_on), meetingOn: text(t.meeting_on), nextStep: text(t.next_step), nextDue: text(t.next_due),
      note: text(t.status_note) ? { text: text(t.status_note)!, by: text(t.status_note_by), at: text(t.status_note_at) ?? "" } : null,
      agentSends: b.kind === "sale" && agentSites.includes(String(b.site)) && Boolean(b.url) && b.on_sheet !== false && !["Sold", "Removed"].includes(String(b.status ?? "")),
      enquiry: (enquiries.get(id)?.[0] as unknown as Facts["enquiry"]) ?? null,
      mail: mail.get(id) ?? [], tasks: tasks.get(id) ?? [], drafts: drafts.get(id) ?? [], history: history.get(id) ?? [],
      review: review ? { at: String(review.at), recommend: text((review.analysis as { recommend?: string } | null)?.recommend) } : null,
      bundleAt: text(sheets.get(id)?.find((w) => w.kind === "bundle")?.updated_at),
    };
  });
}
