import { type Business, db, link } from "@/lib/db";
import { compose, type Composed } from "@/lib/drafts";
import { followUpLink } from "@/lib/mail";
import { draftProblem } from "@/lib/templates";
import { ago, todoMeta } from "@/lib/todo-meta";
import type { Waiting } from "@/lib/waiting";
import { WaitingRow } from "./actions-box";
import { type Review, ReviewBlock } from "./review-block";
import { type NewListing, NewReview } from "./new-review";
import type { TodoItem } from "./todo-board";

/**
 * The To do cards for a set of tasks: what each looks like, and its own buttons (rendered here, on the server). The
 * deal page passes its business, so a due follow-up shows the email it would draft.
 */
export async function todoItems(entries: { id: string; name: string; w: Waiting }[], opts: { back: string; withDeal: boolean; business?: Business }): Promise<TodoItem[]> {
  const now = Date.now();
  let followPreview: Composed | null = null;
  let followProblem: string | null = null;
  const follow = opts.business ? entries.find((e) => e.w.kind === "follow") : undefined;
  if (follow?.w.kind === "follow" && follow.w.next.kind === "follow_up") {
    followPreview = await compose(follow.id, follow.w.next.template);
    followProblem = followPreview ? draftProblem(followPreview) : null;
  }
  // The analyst's reviews, so a decision can be read and answered right in its card, without leaving the list.
  const deciding = [...new Set(entries.filter((e) => e.w.kind === "ask" && e.w.payload?.kind === "decide").map((e) => e.id))];
  // Where each deal stands and its stage: the decision cards show it, and so does each business's heading on the list.
  const ids = [...new Set(opts.withDeal ? entries.map((e) => e.id) : deciding)];
  const [{ data: reviews }, { data: wheres }] = ids.length
    ? await Promise.all([
      deciding.length ? db().from("evaluations").select("business_id, analysis").in("business_id", deciding) : Promise.resolve({ data: [] }),
      db().from("tracking").select("business_id, where_now, stage").in("business_id", ids),
    ])
    : [{ data: [] }, { data: [] }];
  const reviewOf = new Map((reviews ?? []).filter((r) => r.analysis).map((r) => [r.business_id as string, r.analysis as Review]));
  const whereOf = new Map((wheres ?? []).map((t) => [t.business_id as string, t.where_now as string | null]));
  const stageOf = new Map((wheres ?? []).map((t) => [t.business_id as string, t.stage as string | null]));
  return entries.map(({ id, name, w }) => {
    const href = link(id);
    const thread = (w.kind === "docs" || w.kind === "reply") && w.thread ? followUpLink(name, [], w.thread) : null;
    const meta = todoMeta(w, href, thread);
    // The review says the same line right below: once is enough.
    if (meta.group === "decide" && reviewOf.get(id)?.headline === meta.sub) meta.sub = null;
    return {
      uid: `${id}|${w.key}`,
      ref: { id, key: w.key, kind: w.kind, agentKind: meta.agentKind, title: meta.title, at: w.at },
      meta, ago: ago(w.at, now), due: w.due,
      deal: opts.withDeal ? { id, name, href: `${href}#actions`, stage: stageOf.get(id) ?? null, where: (whereOf.get(id) ?? "").replace(/ Tom next: .*$/, "") || null } : null,
      detail: (
        <>
        {w.kind === "ask" && w.payload?.kind === "decide" && reviewOf.has(id) ? <ReviewBlock review={reviewOf.get(id)!} short /> : null}
        <WaitingRow id={id} name={name} w={w} back={opts.back} inCard business={opts.business}
          followPreview={w.kind === "follow" ? followPreview : null} followProblem={w.kind === "follow" ? followProblem : null} />
        </>
      ),
    };
  });
}

/** Ticks, removals and answers today (Perth time), for the ring at the top of the list. */
export async function doneToday(): Promise<number> {
  const perth = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const { count } = await db().from("todo_events").select("id", { count: "exact", head: true })
    .in("event", ["done", "skipped", "approved", "changed", "declined"]).gte("at", `${perth}T00:00:00+08:00`);
  return count ?? 0;
}

const money = (v: unknown) => (typeof v === "number" ? `$${Math.round(v).toLocaleString("en-AU")}` : v ? String(v) : null);

/**
 * The recurring task, every day: the new businesses nobody has marked yet (last 14 days, the first copy of each), to
 * mark Interested or Not for us. Pinned first on the Dashboard; when they're all marked it says so until tomorrow.
 */
export async function dailyReview(): Promise<TodoItem> {
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const { data } = await db().from("find_list").select("id, name, display_name, suburb, price_text, turnover, profit, types, site, url, first_seen")
    .eq("kind", "sale").eq("mark", "Not reviewed").eq("on_sheet", true).is("same_as", null).neq("status", "Removed")
    .gte("first_seen", since).order("first_seen", { ascending: false }).limit(40);
  const now = Date.now();
  const items: NewListing[] = (data ?? []).map((b) => ({
    id: b.id, name: b.display_name || b.name, suburb: b.suburb, price: b.price_text, turnover: money(b.turnover), profit: money(b.profit),
    kinds: Array.isArray(b.types) ? b.types.slice(0, 4).join(", ") : null, site: b.site, url: b.url, seen: ago(b.first_seen, now),
  }));
  const n = items.length;
  return {
    uid: "daily|new", startOpen: n > 0,
    ref: { id: "", key: "daily:new", kind: "daily", title: "Review today's new businesses", at: new Date().toISOString() },
    meta: { group: "daily", tone: n ? "mint" : "grey", tag: "Every day",
      title: n ? `Review ${n} new ${n === 1 ? "business" : "businesses"}: interested or not for us?` : "New businesses: all reviewed for today",
      sub: n ? "A quick look at each one. Interested goes on your Shortlist." : "Back tomorrow with the new ones.", verdict: null, quick: null, check: "none", agentKind: null },
    ago: "", deal: null, detail: <NewReview items={items} />,
  };
}
