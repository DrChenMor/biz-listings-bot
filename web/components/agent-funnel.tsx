import Link from "next/link";
import { RefreshWhile } from "@/components/refresh-while";
import { db } from "@/lib/db";
import { busy, current, funnel } from "@/lib/funnel";

/** "10 Dec, 11:05" in Perth time. */
export function stamp(moment: string): string {
  return new Date(moment).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Perth" });
}

const ICON = { done: "✓", now: "", todo: "", problem: "!" } as const;

/** What the agent has done on this deal, at a glance: six steps, the one it's at, and its AI cost. Hover a step for more. */
export async function AgentFunnel({ id, stage }: { id: string; stage: string | null }) {
  const { data: enquiry } = await db().from("enquiries").select("id, status, detail, asked_by, requested_at, sent_at").eq("business_id", id).maybeSingle();
  if (!enquiry) return null;
  const [{ data: replies }, { data: evaluation }, { data: runs }] = await Promise.all([
    db().from("agent_emails").select("at, kind, summary, sender").eq("enquiry_id", enquiry.id).eq("direction", "in").order("at"),
    db().from("evaluations").select("at").eq("business_id", id).maybeSingle(),
    db().from("ai_runs").select("cost_usd").eq("business_id", id).neq("status", "blocked"),
  ]);
  const steps = funnel({ enquiry, replies: replies ?? [], stage, evaluatedAt: evaluation?.at ?? null });
  const at = current(steps);
  const cost = (runs ?? []).reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0);

  return (
    <section className="funnel" aria-label="Broker agent progress">
      <RefreshWhile seconds={busy(enquiry.status) ? 10 : 60} />
      <div className="fhead">
        <span className="ftitle">Broker agent</span>
        <span className={`fnow ${at.state}`}>{at.state === "done" ? "All done" : at.label}: {at.tip}</span>
        <Link className="fcost" href="/ai" title="What the AI has cost on this deal so far. Opens AI spend.">AI {cost < 0.01 && cost > 0 ? "<$0.01" : `$${cost.toFixed(2)}`}</Link>
      </div>
      <ol className="fsteps">
        {steps.map((s) => (
          <li key={s.key} className={`fstep ${s.state}`} tabIndex={0}>
            <span className="fdot" aria-hidden>{ICON[s.state]}</span>
            <span className="flabel">{s.label}</span>
            <span className="ftip" role="tooltip"><b>{s.label}</b>{s.at ? ` · ${stamp(s.at)}` : ""}<br />{s.tip}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
