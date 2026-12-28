/** The Dashboard's small cards: loads the facts for each business and builds what's inside its card. Server only. */
import type { DealCard } from "@/components/deal-cards";
import { MoveButtons, NextMove, PassButton } from "@/components/next-move";
import { TodoBoard, type TodoItem } from "@/components/todo-board";
import { db, link } from "./db";
import { cardFace } from "./deal-cards";
import { onTheCard } from "./move-buttons";
import { type DealMove, dealMoves, showsMoves } from "./next-move-load";

type Deal = { id: string; name: string; stage: string; waitingOn: string | null; where: string | null; note: string | null };

export async function dealCards(user: string, deals: Deal[], tasks: TodoItem[]): Promise<DealCard[]> {
  const now = Date.now();
  const ids = deals.map((d) => d.id);
  const [{ data: enquiries }, { data: steps }, moves] = await Promise.all([
    ids.length ? db().from("enquiries").select("business_id, status, follow_ups").in("business_id", ids).in("status", ["Queued", "Sending"]) : Promise.resolve({ data: [] }),
    db().from("activity").select("business_id, agent, text, story, state, at").not("story", "is", null).gte("at", new Date(now - 45 * 60_000).toISOString()).order("at", { ascending: false }).limit(500),
    showsMoves(user).then((yes) => (yes ? dealMoves() : [] as DealMove[])).catch(() => [] as DealMove[]),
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
    const enquiry = (enquiries ?? []).find((e) => e.business_id === d.id) ?? null;
    const face = cardFace({ tasks: mine.map((t) => t.meta.title), move: move?.move ?? null, enquiry, working: working.get(d.id) ?? null, waitingOn: d.waitingOn, where: d.where, note: d.note, stage: d.stage }, now);
    const deciding = mine.some((t) => t.meta.group === "decide");
    const ask = move && !onTheCard(move.move, mine.length, deciding) ? move : null;
    const status = d.where?.replace(/ Tom next: .*$/, "") || d.note;
    // The closed card's own buttons: the first task's, or the answers to the question. Only when it's his turn.
    const quick = mine[0]?.meta.quick;
    const go = quick ? { label: quick.label, href: quick.expand ? null : quick.href.replace(/^\?/, "/?"), outside: quick.outside } : null;
    const buttons = !mine.length && ask && face.group === "you" ? <MoveButtons deal={ask} back="/#todo" page={link(d.id)} max={2} /> : null;
    return {
      ...face, id: d.id, name: d.name, stage: d.stage, href: link(d.id), more: Math.max(0, mine.length - 1), go, buttons,
      body: (
        <>
          {status && status !== face.line ? <p className="dc-status"><b>Where it stands</b>{status}</p> : null}
          {ask ? <NextMove deal={ask} email={null} review={null} back="/#todo" page={link(d.id)} /> : null}
          {mine.length ? <TodoBoard items={mine} showFilters={false} empty="All done here." refreshAfter /> : null}
          {!ask && d.stage !== "Passed" && !deciding && !mine.some((t) => t.meta.group === "email") ? <PassButton id={d.id} back="/#todo" /> : null}
        </>
      ),
    };
  });
  // His tasks in the order the list has them, decisions first; the rest by name.
  const place = new Map([...tasks.filter((t) => t.meta.group === "decide"), ...tasks.filter((t) => t.meta.group !== "decide")].flatMap((t, i) => (t.deal?.id ? [[t.deal.id, i] as const] : [])).reverse());
  return cards.sort((a, b) => (place.get(a.id) ?? 1e6) - (place.get(b.id) ?? 1e6) || Number(b.live) - Number(a.live) || a.name.localeCompare(b.name));
}
