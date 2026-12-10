import Link from "next/link";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { db, link, nameOf, PASSED, when } from "@/lib/db";
import { archiveBusiness, draftFollowUp } from "@/lib/actions";
import { spendingAlert } from "@/lib/budget";
import { followUpsDue } from "@/lib/followups";
import { headline } from "@/lib/waiting";
import { waitingFor } from "@/lib/waiting-load";
import { DEFAULT_TEMPLATES } from "@/lib/templates";
import { QuickList, QuickRow, StageTiles } from "@/components/quick-list";
import { AgentStrip } from "@/components/agent-strip";
import { Suspense } from "react";

export const dynamic = "force-dynamic";

async function count(filter: (q: any) => any): Promise<number> {
  const { count: total, error } = await filter(db().from("businesses").select("id", { count: "exact", head: true }).eq("on_sheet", true).is("same_as", null));
  if (error) throw new Error(error.message);
  return total ?? 0;
}

export default async function Today() {
  const user = await requireUser();
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  // Everything at once: one round trip's wait instead of eight in a row.
  const [forSale, practices, privateSellers, newThisWeek, { data: steps }, { data: fresh }, { data: runs }, due, { data: pipe }, aiAlert] = await Promise.all([
    count((q) => q.eq("kind", "sale").neq("status", "Removed")),
    count((q) => q.eq("kind", "practice")),
    count((q) => q.eq("route", "Private seller").neq("status", "Removed")),
    count((q) => q.eq("kind", "sale").gte("first_seen", weekAgo)),
    db().from("tracking").select("business_id, next_step, next_due, owner, display_name, businesses(name)")
      .not("next_step", "is", null).is("archived_at", null).order("next_due", { ascending: true, nullsFirst: false }).limit(8),
    db().from("businesses").select("id, name, suburb, price_text, route, tracking(display_name, archived_at)")
      .eq("kind", "sale").eq("on_sheet", true).is("same_as", null).neq("status", "Removed")
      .order("first_seen", { ascending: false, nullsFirst: false }).limit(12),
    db().from("site_runs").select("*").order("site"),
    followUpsDue(),
    db().from("tracking").select("business_id, stage, status_note, status_note_at, status_note_by, approached_on, followed_up_on, display_name, product, location, updated_at, businesses(name, suburb, category)")
      .is("archived_at", null).order("updated_at", { ascending: false }),
    spendingAlert().catch(() => null),
  ]);
  const newest = (fresh ?? []).map((b: any) => ({ ...b, tracking: Array.isArray(b.tracking) ? b.tracking[0] : b.tracking }))
    .filter((b: any) => !b.tracking?.archived_at).slice(0, 8);
  // The pipeline at a glance: how many at each stage, and the businesses touched most recently with their status.
  const working = ((pipe ?? []) as unknown as (QuickRow & { updated_at: string })[]).filter((r) => r.stage !== PASSED);
  const touched = (r: { updated_at: string; status_note_at?: string | null }) => [r.updated_at, r.status_note_at ?? ""].sort().pop() ?? "";
  const latest = [...working].sort((a, b) => touched(b).localeCompare(touched(a))).slice(0, 8);
  // What waits for Tom across the deals (the Actions box on each page). Follow-ups have their own list below.
  const waitingMap = await waitingFor(working.map((r) => r.business_id));
  const waitCounts = new Map([...waitingMap].map(([id, items]) => [id, items.length + (due.some((d) => d.id === id) ? 1 : 0)]));
  const nameById = new Map(working.map((r) => [r.business_id, nameOf(r.businesses, r)]));
  const waitingList = [...waitingMap].flatMap(([id, items]) => items.map((w) => ({ id, w })))
    .sort((a, b) => b.w.at.localeCompare(a.w.at));

  return (
    <Shell user={user} active="/">
      <h1>Today</h1>
      <p className="lede">Real data, copied from the Google Sheet.</p>
      {aiAlert ? <p className="note warn">{aiAlert} <Link href="/ai">See AI spending</Link></p> : null}
      <div className="stats">
        <Link className="stat" href="/find?area=all"><span className="statnum">{forSale.toLocaleString()}</span><span className="statlab">For sale in WA</span></Link>
        <Link className="stat" href="/find?route=Private+seller&area=all"><span className="statnum">{privateSellers.toLocaleString()}</span><span className="statlab">Private sellers</span></Link>
        <Link className="stat" href="/find?area=all&fresh=1"><span className="statnum">{newThisWeek.toLocaleString()}</span><span className="statlab">New this week</span></Link>
        <Link className="stat" href="/find?show=practice&area=all"><span className="statnum">{practices.toLocaleString()}</span><span className="statlab">Health practices</span></Link>
      </div>
      <Suspense fallback={null}><AgentStrip /></Suspense>
      {working.length ? (
        <section className="card overview">
          <div className="phead">
            <h2>Pipeline <span className="lsub inline">{working.length} businesses</span></h2>
            <Link href="/pipeline" className="qbtn">Open the pipeline</Link>
          </div>
          <StageTiles rows={working} />
          <h3>Latest</h3>
          <QuickList rows={latest} here="/" groups={null} waiting={waitCounts} label="Latest in the pipeline" />
        </section>
      ) : null}
      {waitingList.length ? (
        <section className="card" style={{ marginBottom: 14 }}>
          <h2>Waiting for you <span className="lsub inline">{waitingList.length}</span></h2>
          <p className="lsub">Replies, documents and drafts that need a decision. Each opens the deal&apos;s Actions box.</p>
          {waitingList.slice(0, 8).map(({ id, w }) => (
            <Link className="item" key={`${id}-${w.key}`} href={`${link(id)}#actions`}>
              <span className="ltitle">{nameById.get(id) ?? id}</span><span className="lsub">{headline(w)}</span>
            </Link>
          ))}
          {waitingList.length > 8 ? <p className="lsub">{waitingList.length - 8} more: see “waiting” on the Pipeline.</p> : null}
        </section>
      ) : null}
      <div className="cards">
        <section className="card"><h2>Follow up due {due.length ? <span className="lsub">({due.length})</span> : null}</h2>
          <p className="lsub">Approached and no reply. Follow-ups at 5, 12 and 20 days; each button drafts the email in Gmail for you to send.</p>
          {due.length ? due.slice(0, 8).map((d) => (
            <div className="item duerow" key={d.id}>
              <Link href={d.page} className="ltitle">{d.name}</Link>
              <span className="lsub">{d.days} days since the approach
                {d.next.kind === "archive" ? " · three follow-ups and no reply" : !d.canDraft ? <> · <Link href={d.page}>add a contact to email them</Link></> : null}</span>
              {d.next.kind === "follow_up" && d.canDraft ? (
                <form action={draftFollowUp}>
                  <input type="hidden" name="id" value={d.id} /><input type="hidden" name="template" value={d.next.template} /><input type="hidden" name="back" value="/" />
                  <button type="submit" className="plain">Draft {DEFAULT_TEMPLATES[d.next.template].name.toLowerCase()}</button>
                </form>
              ) : null}
              {d.next.kind === "archive" ? (
                <form action={archiveBusiness}>
                  <input type="hidden" name="id" value={d.id} /><input type="hidden" name="move_folder" value="yes" /><input type="hidden" name="back" value="/" />
                  <button type="submit" className="plain dark">Archive</button>
                </form>
              ) : null}
            </div>
          )) : <p className="lsub">Nothing due. Every approached business has a reply or a follow-up in hand.</p>}
          {due.length > 8 ? <Link className="lsub" href="/pipeline?stage=Approached">and {due.length - 8} more on the Pipeline</Link> : null}
        </section>
        <section className="card"><h2>Do next</h2>
          {steps?.length ? steps.map((s: any) => (
            <Link className="item" key={s.business_id} href={link(s.business_id)}>
              <span className="ltitle">{s.next_step}</span>
              <span className="lsub">{s.businesses ? nameOf(s.businesses, s) : ""}{s.next_due ? ` · due ${when(s.next_due)}` : ""}{s.owner ? ` · ${s.owner}` : ""}</span>
            </Link>
          )) : <p className="lsub">Nothing yet. Open a business in Find and set its next step.</p>}
        </section>
        <section className="card"><h2>Newest for sale</h2>
          {newest.map((b: any) => (
            <Link className="item" key={b.id} href={link(b.id)}>
              <span className="ltitle">{nameOf(b, b.tracking)}</span>
              <span className="lsub">{[b.suburb, b.price_text, b.route].filter(Boolean).join(" · ")}</span>
            </Link>
          ))}
        </section>
        <section className="card"><h2>Bots</h2>
          {runs?.map((r: any) => (
            <div className="item" key={r.site}>
              <span className="ltitle">{r.site}</span>
              <span className="lsub">{r.started} · {r.result}</span>
            </div>
          ))}
        </section>
      </div>
    </Shell>
  );
}
