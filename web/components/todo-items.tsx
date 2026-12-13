import { type Business, db, link } from "@/lib/db";
import { compose, type Composed } from "@/lib/drafts";
import { followUpLink } from "@/lib/mail";
import { draftProblem } from "@/lib/templates";
import { ago, todoMeta } from "@/lib/todo-meta";
import type { Waiting } from "@/lib/waiting";
import { WaitingRow } from "./actions-box";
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
  return entries.map(({ id, name, w }) => {
    const href = link(id);
    const thread = (w.kind === "docs" || w.kind === "reply") && w.thread ? followUpLink(name, [], w.thread) : null;
    const meta = todoMeta(w, href, thread);
    return {
      uid: `${id}|${w.key}`,
      ref: { id, key: w.key, kind: w.kind, agentKind: meta.agentKind, title: meta.title, at: w.at },
      meta, ago: ago(w.at, now),
      deal: opts.withDeal ? { name, href: `${href}#actions` } : null,
      detail: (
        <WaitingRow id={id} name={name} w={w} back={opts.back} inCard business={opts.business}
          followPreview={w.kind === "follow" ? followPreview : null} followProblem={w.kind === "follow" ? followProblem : null} />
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
