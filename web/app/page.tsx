import Link from "next/link";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { Hello } from "@/components/hello";
import { db, nameOf, PASSED } from "@/lib/db";
import { spendingAlert } from "@/lib/budget";
import { ORDER } from "@/lib/waiting";
import { passedEmails, tomsFollowUps, waitingFor } from "@/lib/waiting-load";
import { sendingAlarm } from "@/lib/sending-alarm";
import { PassTidy } from "@/components/pass-tidy";
import { DeskBox, Heartbeat } from "@/components/desk-box";
import { type QuickRow, StageTiles } from "@/components/quick-list";
import { TodoBoard } from "@/components/todo-board";
import { dailyReview, doneToday, todoItems } from "@/components/todo-items";
import { AgentStrip } from "@/components/agent-strip";
import { AwayBox } from "@/components/away-box";
import { Suspense } from "react";

export const dynamic = "force-dynamic";


async function count(filter: (q: any) => any): Promise<number> {
  const { count: total, error } = await filter(db().from("businesses").select("id", { count: "exact", head: true }).eq("on_sheet", true).is("same_as", null));
  if (error) throw new Error(error.message);
  return total ?? 0;
}

export default async function Dashboard() {
  const user = await requireUser();
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  // Everything at once: one round trip's wait instead of several in a row.
  const [forSale, practices, privateSellers, newThisWeek, follows, { data: pipe }, aiAlert, sending, unsent] = await Promise.all([
    count((q) => q.eq("kind", "sale").neq("status", "Removed")),
    count((q) => q.eq("kind", "practice")),
    count((q) => q.eq("route", "Private seller").neq("status", "Removed")),
    count((q) => q.eq("kind", "sale").gte("first_seen", weekAgo)),
    tomsFollowUps(),
    db().from("tracking").select("business_id, stage, display_name, businesses(name)").is("archived_at", null),
    spendingAlert().catch(() => null),
    sendingAlarm().catch(() => null),
    passedEmails(),
  ]);
  const working = ((pipe ?? []) as unknown as (QuickRow & { businesses: { name: string } })[]).filter((r) => r.stage !== PASSED);
  const nameById = new Map(working.map((r) => [r.business_id, nameOf(r.businesses, r)]));
  const waitingMap = await waitingFor(working.map((r) => r.business_id), follows);
  const todo = [...waitingMap].flatMap(([id, items]) => items.map((w) => ({ id, w })))
    .sort((a, b) => ORDER.indexOf(a.w.kind) - ORDER.indexOf(b.w.kind) || b.w.at.localeCompare(a.w.at));
  const [tasks, done, daily] = await Promise.all([
    todoItems([...todo.map(({ id, w }) => ({ id, name: nameById.get(id) ?? id, w })), ...unsent], { back: "/#todo", withDeal: true }),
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
      {sending ? <p className="note warn" role="alert">{sending} <Link href="/agent">See the agents</Link></p> : null}
      <Suspense fallback={null}><PassTidy deals={working.map((r) => ({ id: r.business_id, name: nameById.get(r.business_id) ?? r.business_id, stage: r.stage }))} /></Suspense>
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
        <Suspense fallback={null}><Heartbeat /></Suspense>
        <TodoBoard items={cards} doneToday={done} foldable empty="Nothing needs you right now. The agent is on it." />
      </section>
      <Suspense fallback={null}><DeskBox /></Suspense>
      <Suspense fallback={null}><AwayBox /></Suspense>
      <Suspense fallback={null}><AgentStrip /></Suspense>
    </Shell>
  );
}
