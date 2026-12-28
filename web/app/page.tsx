import Link from "next/link";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { Hello } from "@/components/hello";
import { db, nameOf, PASSED } from "@/lib/db";
import { spendingAlert } from "@/lib/budget";
import { ORDER } from "@/lib/waiting";
import { passedEmails, tomsFollowUps, waitingFor } from "@/lib/waiting-load";
import { sendingAlarm } from "@/lib/sending-alarm";
import { PassEmails, passEmails, PassTidy, saidPassOn } from "@/components/pass-card";
import { DeskBox, Heartbeat } from "@/components/desk-box";
import { type QuickRow, StageTiles } from "@/components/quick-list";
import { type DealCard, DealCards } from "@/components/deal-cards";
import { Fold } from "@/components/fold";
import { dealCards } from "@/lib/deal-cards-load";
import { dailyReview, doneToday, todoItems } from "@/components/todo-items";
import { AgentStrip } from "@/components/agent-strip";
import { AwayBox } from "@/components/away-box";
import { Bot, Store, Workflow } from "lucide-react";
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
  const [forSale, practices, privateSellers, newThisWeek, follows, { data: pipe }, aiAlert, sending, unsent, passes] = await Promise.all([
    count((q) => q.eq("kind", "sale").neq("status", "Removed")),
    count((q) => q.eq("kind", "practice")),
    count((q) => q.eq("route", "Private seller").neq("status", "Removed")),
    count((q) => q.eq("kind", "sale").gte("first_seen", weekAgo)),
    tomsFollowUps(),
    db().from("tracking").select("business_id, stage, display_name, status_note, waiting_on, where_now, businesses(name)").is("archived_at", null),
    spendingAlert().catch(() => null),
    sendingAlarm().catch(() => null),
    passedEmails(),
    passEmails(),
  ]);
  const working = ((pipe ?? []) as unknown as (QuickRow & { businesses: { name: string }; waiting_on: string | null; where_now: string | null })[]).filter((r) => r.stage !== PASSED);
  const nameById = new Map(working.map((r) => [r.business_id, nameOf(r.businesses, r)]));
  const waitingMap = await waitingFor(working.map((r) => r.business_id), follows);
  const todo = [...waitingMap].flatMap(([id, items]) => items.map((w) => ({ id, w })))
    .sort((a, b) => ORDER.indexOf(a.w.kind) - ORDER.indexOf(b.w.kind) || b.w.at.localeCompare(a.w.at));
  const onPassCard = new Set(passes.map((p) => p.business_id)); // the pass card has these: not twice
  const [tasks, done, daily] = await Promise.all([
    todoItems([...todo.map(({ id, w }) => ({ id, name: nameById.get(id) ?? id, w })), ...unsent.filter((u) => !onPassCard.has(u.id))], { back: "/#todo", withDeal: true }),
    doneToday(),
    dailyReview(),
  ]);
  const toReview = daily.startOpen ? Number(/\d+/.exec(daily.meta.title)?.[0] ?? 0) : 0;
  const deals = working.map((r) => ({ id: r.business_id, name: nameById.get(r.business_id) ?? r.business_id, stage: r.stage, waitingOn: r.waiting_on, where: r.where_now, note: r.status_note ?? null }));
  const said = await saidPassOn(deals); // on the pass card, so not on a small card of their own as well
  const today: DealCard[] = toReview ? [{ id: "new", name: `${toReview} new ${toReview === 1 ? "business" : "businesses"} to look at`, stage: null, href: null, group: "you", who: "You", live: false,
    line: "Interested, or not for us?", more: 0, go: null, buttons: null, body: daily.detail }] : [];
  const cards = [...today, ...(await dealCards(user, deals, tasks)).filter((c) => !said.some((x) => x.id === c.id))];
  const yours = cards.filter((c) => c.group === "you").length;

  return (
    <Shell user={user} active="/">
      <Hello user={user} tasks={yours - today.length} fresh={toReview} />
      {aiAlert ? <p className="note warn">{aiAlert} <Link href="/ai">See AI spending</Link></p> : null}
      {sending ? <p className="note warn" role="alert">{sending} <Link href="/agent">See the agents</Link></p> : null}
      <PassEmails rows={passes} />
      <PassTidy rows={said} />
      <section className="dc-wrap" id="todo" aria-label="Your businesses">
        <DealCards cards={cards} />
        <Suspense fallback={null}><Heartbeat done={done} /></Suspense>
      </section>
      <Suspense fallback={null}><DeskBox /></Suspense>
      <div className="folds home-folds">
        <Fold id="stages" icon={<Workflow />} title="Pipeline" summary={`${working.length} businesses, by stage`}>
          <StageTiles rows={working} />
          <Link href="/pipeline" className="qbtn">Open the pipeline</Link>
        </Fold>
        <Fold id="market" icon={<Store />} title="For sale in WA" summary={`${forSale.toLocaleString()} businesses, ${newThisWeek.toLocaleString()} new this week`}>
          <div className="stats">
            <Link className="stat" href="/find?area=all"><span className="statnum">{forSale.toLocaleString()}</span><span className="statlab">For sale in WA</span></Link>
            <Link className="stat" href="/find?route=Private+seller&area=all"><span className="statnum">{privateSellers.toLocaleString()}</span><span className="statlab">Private sellers</span></Link>
            <Link className="stat" href="/find?area=all&fresh=1"><span className="statnum">{newThisWeek.toLocaleString()}</span><span className="statlab">New this week</span></Link>
            <Link className="stat" href="/find?show=practice&area=all"><span className="statnum">{practices.toLocaleString()}</span><span className="statlab">Health practices</span></Link>
          </div>
        </Fold>
        <Fold id="agents" icon={<Bot />} title="Agents" summary="Where each enquiry has got to">
          <Suspense fallback={null}><AgentStrip /></Suspense>
        </Fold>
      </div>
      <Suspense fallback={null}><AwayBox /></Suspense>
    </Shell>
  );
}
