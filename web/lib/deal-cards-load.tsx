/** The Dashboard's small cards: loads the facts for each business and builds what's inside its card. Server only. */
import type { DealCard } from "@/components/deal-cards";
import { SaveButton } from "@/components/save-button";
import { MoveButtons, NextMove, PassButton } from "@/components/next-move";
import { TodoBoard, type TodoItem } from "@/components/todo-board";
import { closeWaiting } from "./actions";
import { db, link } from "./db";
import { agentsHave, cardFace } from "./deal-cards";
import { onTheCard } from "./move-buttons";
import type { DealMove } from "./next-move-load";
import { DriveUpload } from "@/components/drive-upload";
import { Happened } from "@/components/happened";
import { Later, PlannedLine } from "@/components/later";
import { type Entry, shortDay } from "./schedule";

type Deal = { id: string; name: string; stage: string; waitingOn: string | null; where: string | null; note: string | null };

/** moves: each business's question, when this person sees them. later: what he planned for a later day, by business. */
export async function dealCards(deals: Deal[], tasks: TodoItem[], moves: DealMove[], later: Map<string, Entry[]>): Promise<DealCard[]> {
  const now = Date.now();
  const ids = deals.map((d) => d.id);
  const [{ data: enquiries }, { data: steps }] = await Promise.all([
    ids.length ? db().from("enquiries").select("business_id, status, follow_ups").in("business_id", ids).in("status", ["Queued", "Sending"]) : Promise.resolve({ data: [] }),
    db().from("activity").select("business_id, agent, text, story, state, at").not("story", "is", null).gte("at", new Date(now - 45 * 60_000).toISOString()).order("at", { ascending: false }).limit(500),
  ]);
  // An agent is on it only if the newest step of that piece of work is still open. The Sender's own word is its queue.
  const told = new Set<string>();
  const working = new Map<string, { agent: string; text: string; at: string }>();
  for (const s of steps ?? []) {
    const key = `${s.business_id}|${s.story}`;
    if (told.has(key)) continue;
    told.add(key);
    if (s.state === "working" && s.agent && s.agent !== "Sender" && !working.has(s.business_id)) working.set(s.business_id, { agent: s.agent, text: s.text, at: s.at });
  }
  const tasksOf = new Map<string, TodoItem[]>();
  for (const t of tasks) if (t.deal?.id) tasksOf.set(t.deal.id, [...(tasksOf.get(t.deal.id) ?? []), t]);
  // Passed businesses with an email still waiting have tasks and aren't among the active ones.
  const extra: Deal[] = [...tasksOf].filter(([id]) => !ids.includes(id)).map(([id, [t]]) => ({ id, name: t.deal!.name, stage: t.deal!.stage ?? "Passed", waitingOn: null, where: t.deal!.where ?? null, note: null }));

  const cards = [...deals, ...extra].map((d): DealCard => {
    const mine = tasksOf.get(d.id) ?? [];
    const move = moves.find((m) => m.id === d.id) ?? null;
    const wait = later.get(d.id) ?? [];
    const enquiry = (enquiries ?? []).find((e) => e.business_id === d.id) ?? null;
    const given = mine.filter((t) => agentsHave(t.meta.holder, t.ref.at, now));
    const his = mine.filter((t) => !given.includes(t));
    const face = cardFace({ tasks: his.map((t) => t.meta.title), given: given[0]?.meta.title ?? null, move: move?.move ?? null, enquiry, working: working.get(d.id) ?? null, waitingOn: d.waitingOn, where: d.where, note: d.note, stage: d.stage,
      planned: wait[0] ? { day: shortDay(wait[0].day!), title: wait[0].title } : null, back: move?.move.whose !== "agent" && move?.move.until ? shortDay(move.move.until) : null }, now);
    const deciding = mine.some((t) => t.meta.group === "decide");
    const ask = move && !onTheCard(move.move, mine.length, deciding) && !wait.some((e) => e.key === `move:${move.move.state}` || e.title === move.move.text) ? move : null;
    // A step set for a later day waits under what he has to do today.
    const after = Boolean(mine.length && ask?.move.until);
    // What "Later" and dragging the card put off: its first task, or its question.
    const first = mine.find((t) => t.ref.key && t.ref.id);
    const task = first ? { id: first.ref.id, key: first.ref.key, title: first.meta.title }
      : ask && ask.move.whose === "tom" && !ask.move.until ? { id: d.id, key: `move:${ask.move.state}`, title: ask.move.text } : null;
    const status = d.where?.replace(/ Tom next: .*$/, "") || d.note;
    // The closed card's own buttons: the first task's, or the answers to the question. Only when it's his turn.
    const quick = his[0]?.meta.quick;
    const go = quick ? { label: quick.label, href: quick.expand ? null : quick.href.replace(/^\?/, "/?"), outside: quick.outside } : null;
    const buttons = !mine.length && ask && face.group === "you" ? <MoveButtons deal={ask} back="/#todo" page={link(d.id)} max={2} />
      : his[0]?.meta.holder === "him" && !quick ? (
        <form action={closeWaiting}>
          <input type="hidden" name="id" value={d.id} /><input type="hidden" name="key" value={his[0].ref.key} /><input type="hidden" name="title" value={his[0].meta.title} /><input type="hidden" name="back" value="/#todo" />
          <SaveButton className="btn primary dc-go">Done</SaveButton>
        </form>
      ) : null;
    return {
      ...face, id: d.id, name: d.name, stage: d.stage, href: link(d.id), more: Math.max(0, mine.length - 1), go, buttons, task: d.stage === "Passed" ? null : task,
      body: (
        <>
          {status && status !== face.line ? <p className="dc-status"><b>Where it stands</b>{status}</p> : null}
          {ask && !after ? <NextMove deal={ask} email={null} review={null} back="/#todo" page={link(d.id)} /> : null}
          {wait.map((e) => <PlannedLine key={e.uid} task={{ id: d.id, key: e.key!, title: e.title }} day={e.day!} />)}
          {mine.length ? <TodoBoard items={mine.map((t, i) => (i === 0 && t.meta.quick?.expand ? { ...t, startOpen: true } : t))} showFilters={false} empty="All done here." refreshAfter /> : null}
          {ask && after ? <NextMove deal={ask} email={null} review={null} back="/#todo" page={link(d.id)} /> : null}
          {d.stage !== "Passed" ? (
            <div className="dc-acts">
              <Happened id={d.id} task={ask && !mine.length ? { key: `move:${ask.move.state}`, title: ask.move.text } : !mine.length && wait[0]?.key ? { key: wait[0].key, title: wait[0].title } : null} label="Add an update" />
              {ask && !mine.length && task ? <Later task={task} /> : mine.length || wait.length ? null : <Later task={{ id: d.id, key: "check", title: `Check on ${d.name}`.slice(0, 200) }} label="Remind me" />}
              {!ask && !deciding && !mine.some((t) => t.meta.group === "email") ? <PassButton id={d.id} back="/#todo" /> : null}
            </div>
          ) : null}
          {d.stage !== "Passed" ? <DriveUpload id={d.id} small /> : null}
        </>
      ),
    };
  });
  // His tasks in the order the list has them, decisions first; the rest by name.
  const place = new Map([...tasks.filter((t) => t.meta.group === "decide"), ...tasks.filter((t) => t.meta.group !== "decide")].flatMap((t, i) => (t.deal?.id ? [[t.deal.id, i] as const] : [])).reverse());
  return cards.sort((a, b) => (place.get(a.id) ?? 1e6) - (place.get(b.id) ?? 1e6) || Number(b.live) - Number(a.live) || a.name.localeCompare(b.name));
}
