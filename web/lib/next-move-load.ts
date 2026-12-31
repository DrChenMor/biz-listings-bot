/** Loads every active deal and works out its next move (rules in next-move.ts). Reads only. Server only. */
import { AGENT_SITES, db, PASSED, today } from "./db";
import { type Move, nextMove } from "./next-move";
import { type DeskRows, toFacts } from "./next-move-facts";
import { waitingFor, tomsFollowUps } from "./waiting-load";
import { headline } from "./waiting";

const PAGE = 1000;
/** Every row: the database hands out at most 1,000 at a time. */
async function all<T>(ask: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await ask(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

export type Vote = { right: boolean; why: string | null; move: string; by: string; at: string };
export type DealMove = { id: string; name: string; stage: string; move: Move; vote: Vote | null; changed: boolean; onList: string[] };
export const VOTES = "next_move_votes";
export const moveKey = (m: Move) => `${m.state}|${m.whose}|${m.text}`;

export const SHOW_TOM = "next_moves_for_tom";
/**
 * Tom and Chen see the same desk (31 Dec: Tom's had one business that needed him, Chen's had nine, so what Chen checked
 * wasn't what Tom used). Chen can still hide the questions from Tom on /next.
 */
export async function showsMoves(user: string): Promise<boolean> {
  if (user === "Chen") return true;
  const { data } = await db().from("settings").select("value").eq("key", SHOW_TOM).maybeSingle();
  return data?.value !== "false";
}

export async function readVotes(): Promise<Record<string, Vote>> {
  const { data } = await db().from("settings").select("value").eq("key", VOTES).maybeSingle();
  try { return JSON.parse(data?.value ?? "{}"); } catch { return {}; }
}

/** Every active deal's next move, or just one deal's (its page doesn't need what's on the list: it shows the list). */
export async function dealMoves(only?: string): Promise<DealMove[]> {
  const tracking = await all<DeskRows["tracking"][number]>((a, b) => {
    const rows = db().from("tracking")
      .select("business_id, display_name, stage, approached_on, followed_up_on, meeting_on, next_step, next_due, status_note, status_note_by, status_note_at")
      .is("archived_at", null).neq("stage", PASSED);
    return (only ? rows.eq("business_id", only) : rows).order("business_id").range(a, b);
  });
  const ids = tracking.map((t) => t.business_id);
  if (!ids.length) return [];
  const rows = <T,>(table: string, columns: string, order: string) =>
    all<T>((a, b) => db().from(table).select(columns).in("business_id", ids).order(order, { ascending: false }).order("business_id").range(a, b));
  const [businesses, mail, actions, drafts, enquiries, evaluations, worksheets, activity, votes, follows] = await Promise.all([
    all<DeskRows["businesses"][number]>((a, b) => db().from("businesses").select("id, name, site, seller, status, url, kind, on_sheet").in("id", ids).order("id").range(a, b)),
    rows<DeskRows["mail"][number]>("mail", "gmail_id, business_id, thread_id, sent_at, incoming, sender, subject, attachments, checked, plan, body", "sent_at"),
    rows<DeskRows["actions"][number]>("actions", "id, business_id, key, kind, title, detail, proposed_by, status, created_at, payload, decided_by, decided_at", "created_at"),
    rows<DeskRows["drafts"][number]>("drafts", "id, business_id, template, status, in_gmail_at, gmail_message_id, error, question, made_at", "made_at"),
    rows<DeskRows["enquiries"][number]>("enquiries", "business_id, status, follow_ups, requested_at, updated_at, sent_at", "updated_at"),
    rows<DeskRows["evaluations"][number]>("evaluations", "business_id, at, analysis", "at"),
    rows<DeskRows["worksheets"][number]>("worksheets", "business_id, kind, updated_at", "updated_at"),
    rows<DeskRows["activity"][number]>("activity", "business_id, who, text, at", "at"),
    readVotes(), only ? new Map() : tomsFollowUps(),
  ]);
  const waiting = only ? new Map() : await waitingFor(ids, follows);
  const day = today();
  return toFacts({ tracking, businesses, mail, actions, drafts, enquiries, evaluations, worksheets, activity }, AGENT_SITES).flatMap((f) => {
    const move = nextMove(f, day);
    if (!move) return [];
    const vote = votes[f.id] ?? null;
    return [{ id: f.id, name: f.name, stage: f.stage, move, vote, changed: Boolean(vote && vote.move !== moveKey(move)), onList: (waiting.get(f.id) ?? []).map(headline) }];
  });
}
