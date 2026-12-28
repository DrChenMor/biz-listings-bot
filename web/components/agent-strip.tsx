import Link from "next/link";
import { usd } from "@/lib/ai-cost";
import { RefreshWhile } from "@/components/refresh-while";
import { db, link, nameOf } from "@/lib/db";
import { BUCKETS, bucket, busy, current, funnel } from "@/lib/funnel";

type Row = {
  id: number; business_id: string; status: string; detail: string | null; asked_by: string | null; requested_at: string; sent_at: string | null;
  businesses: { name: string; tracking: { display_name: string | null; stage: string | null; archived_at: string | null } | { display_name: string | null; stage: string | null; archived_at: string | null }[] | null } | null;
};

/** Today's view of the broker agent: how many deals sit at each step, and which ones (hover a step). Totals AI spend too. */
export async function AgentStrip() {
  const { data } = await db().from("enquiries")
    .select("id, business_id, status, detail, asked_by, requested_at, sent_at, businesses(name, tracking(display_name, stage, archived_at))")
    .neq("status", "Closed").order("updated_at", { ascending: false }).limit(200);
  const rows = ((data ?? []) as unknown as Row[]).filter((r) => {
    const t = Array.isArray(r.businesses?.tracking) ? r.businesses?.tracking[0] : r.businesses?.tracking;
    return !t?.archived_at;
  });
  if (!rows.length) return <p className="dc-none">No enquiry on its way right now.</p>;
  const ids = rows.map((r) => r.id);
  const [{ data: replies }, { data: evaluations }, { data: runs }] = await Promise.all([
    db().from("agent_emails").select("enquiry_id, at, kind, summary, sender").in("enquiry_id", ids).eq("direction", "in").order("at"),
    db().from("evaluations").select("business_id, at").in("business_id", rows.map((r) => r.business_id)),
    db().from("ai_runs").select("cost_usd").in("business_id", rows.map((r) => r.business_id)).neq("status", "blocked"),
  ]);
  const byStep = new Map<string, { id: string; name: string; tip: string; problem: boolean }[]>(BUCKETS.map((b) => [b.key, []]));
  for (const r of rows) {
    const t = Array.isArray(r.businesses?.tracking) ? r.businesses?.tracking[0] : r.businesses?.tracking;
    const steps = funnel({
      enquiry: r, replies: (replies ?? []).filter((m) => m.enquiry_id === r.id), stage: t?.stage ?? null,
      evaluatedAt: (evaluations ?? []).find((e) => e.business_id === r.business_id)?.at ?? null,
    });
    const at = current(steps);
    byStep.get(bucket(steps))?.push({ id: r.business_id, name: nameOf(r.businesses ?? { name: r.business_id }, t ?? null), tip: at.tip, problem: at.state === "problem" });
  }
  const cost = (runs ?? []).reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0);

  return (
    <section className="card astrip">
      <RefreshWhile seconds={rows.some((r) => busy(r.status)) ? 10 : 60} />
      <div className="phead">
        <h2>Broker agent <span className="lsub inline">{rows.length} {rows.length === 1 ? "deal" : "deals"}</span></h2>
        <span className="actions"><Link href="/ai" className="fcost" title="AI cost on these deals so far">AI {usd(cost)}</Link><Link href="/agent" className="qbtn">Open the agent</Link></span>
      </div>
      <ol className="asteps">
        {BUCKETS.map(({ key, label }) => {
          const deals = byStep.get(key) ?? [];
          return (
            <li key={key} className={`astep${deals.length ? " has" : ""}${deals.some((d) => d.problem) ? " problem" : ""}`} tabIndex={deals.length ? 0 : -1}>
              <span className="anum">{deals.length}</span><span className="alab">{label}</span>
              {deals.length ? (
                <span className="alist" role="tooltip">
                  {deals.map((d) => <Link key={d.id} href={link(d.id)}><b>{d.name}</b><br /><span>{d.tip}</span></Link>)}
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
