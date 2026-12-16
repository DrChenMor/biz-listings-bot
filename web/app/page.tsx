import Link from "next/link";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { Hello } from "@/components/hello";
import { db, nameOf, PASSED } from "@/lib/db";
import { spendingAlert } from "@/lib/budget";
import { followUpsDue } from "@/lib/followups";
import { ORDER } from "@/lib/waiting";
import { waitingFor } from "@/lib/waiting-load";
import { type QuickRow, StageTiles } from "@/components/quick-list";
import { TodoBoard } from "@/components/todo-board";
import { dailyReview, doneToday, todoItems } from "@/components/todo-items";
import { AgentStrip } from "@/components/agent-strip";
import { ComingUp } from "@/components/coming-up";
import { Suspense } from "react";

export const dynamic = "force-dynamic";

const TODO_SHOWN = 40;

async function count(filter: (q: any) => any): Promise<number> {
  const { count: total, error } = await filter(db().from("businesses").select("id", { count: "exact", head: true }).eq("on_sheet", true).is("same_as", null));
  if (error) throw new Error(error.message);
  return total ?? 0;
}

export default async function Dashboard() {
  const user = await requireUser();
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  // Everything at once: one round trip's wait instead of several in a row.
  const [forSale, practices, privateSellers, newThisWeek, due, { data: pipe }, { data: agentDeals }, aiAlert] = await Promise.all([
    count((q) => q.eq("kind", "sale").neq("status", "Removed")),
    count((q) => q.eq("kind", "practice")),
    count((q) => q.eq("route", "Private seller").neq("status", "Removed")),
    count((q) => q.eq("kind", "sale").gte("first_seen", weekAgo)),
    followUpsDue(),
    db().from("tracking").select("business_id, stage, display_name, businesses(name)").is("archived_at", null),
    db().from("enquiries").select("business_id"),
    spendingAlert().catch(() => null),
  ]);
  const working = ((pipe ?? []) as unknown as (QuickRow & { businesses: { name: string } })[]).filter((r) => r.stage !== PASSED);
  const nameById = new Map(working.map((r) => [r.business_id, nameOf(r.businesses, r)]));
  // Follow-ups on deals the agent enquired about are the agent's job (it sends the enquiry again by itself); the rest
  // are Tom's, on the same list.
  const agentOnIt = new Set((agentDeals ?? []).map((e) => e.business_id as string));
  const follows = new Map(due.filter((d) => !agentOnIt.has(d.id)).map((d) => [d.id, d.next]));
  const waitingMap = await waitingFor(working.map((r) => r.business_id), follows);
  const todo = [...waitingMap].flatMap(([id, items]) => items.map((w) => ({ id, w })))
    .sort((a, b) => ORDER.indexOf(a.w.kind) - ORDER.indexOf(b.w.kind) || b.w.at.localeCompare(a.w.at));
  const [tasks, done, daily] = await Promise.all([
    todoItems(todo.slice(0, TODO_SHOWN).map(({ id, w }) => ({ id, name: nameById.get(id) ?? id, w })), { back: "/#todo", withDeal: true }),
    doneToday(),
    dailyReview(),
  ]);
  // The every-day review is pinned first; Tom's decisions come next.
  const toReview = daily.startOpen ? Number(/\d+/.exec(daily.meta.title)?.[0] ?? 0) : 0;
  const cards = [daily, ...tasks.filter((t) => t.meta.group === "decide"), ...tasks.filter((t) => t.meta.group !== "decide")];

  return (
    <Shell user={user} active="/">
      <Hello user={user} tasks={tasks.filter((t) => t.meta.check === "none" || t.meta.group !== "other").length} fresh={toReview} />
      {aiAlert ? <p className="note warn">{aiAlert} <Link href="/ai">See AI spending</Link></p> : null}
      <div className="stats">
        <Link className="stat" href="/find?area=all"><span className="statnum">{forSale.toLocaleString()}</span><span className="statlab">For sale in WA</span></Link>
        <Link className="stat" href="/find?route=Private+seller&area=all"><span className="statnum">{privateSellers.toLocaleString()}</span><span className="statlab">Private sellers</span></Link>
        <Link className={`stat${toReview ? " stat-hot" : ""}`} href={toReview ? "/#todo" : "/find?area=all&fresh=1"}>
          <span className="statnum">{newThisWeek.toLocaleString()}</span>
          <span className="statlab">New this week</span>
          {toReview ? <span className="stat-badge">{toReview} to review</span> : <span className="stat-badge done">All reviewed</span>}
        </Link>
        <Link className="stat" href="/find?show=practice&area=all"><span className="statnum">{practices.toLocaleString()}</span><span className="statlab">Health practices</span></Link>
      </div>
      {working.length ? (
        <section className="card overview">
          <div className="phead">
            <h2>Pipeline <span className="lsub inline">{working.length} businesses</span></h2>
            <Link href="/pipeline" className="qbtn">Open the pipeline</Link>
          </div>
          <StageTiles rows={working} />
        </section>
      ) : null}
      <section className="card todo" id="todo">
        <TodoBoard items={cards} doneToday={done} empty="Nothing needs you right now. The agent is on it." />
        {todo.length > TODO_SHOWN ? <Link className="lsub" href="/pipeline">{todo.length - TODO_SHOWN} more: see “waiting” on the Pipeline.</Link> : null}
      </section>
      <Suspense fallback={<p className="loadingcard">Reading your calendar…</p>}><ComingUp /></Suspense>
      <Suspense fallback={null}><AgentStrip /></Suspense>
    </Shell>
  );
}
