import { AgentTeam } from "@/components/agent-team";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { db, Enquiry, link, statusClass, when } from "@/lib/db";

export const dynamic = "force-dynamic";

type Row = Enquiry & { businesses: { name: string; suburb: string | null } | null };

const GROUPS: { title: string; empty: string; has: (status: string) => boolean }[] = [
  { title: "Needs you", empty: "Nothing is waiting on you.", has: (s) => s === "Needs you" || s === "Stopped" },
  { title: "Under way", empty: "Open a business and press Send first enquiry to start one.", has: (s) => !["Needs you", "Stopped", "Evaluated", "Closed"].includes(s) },
  { title: "Finished", empty: "Nothing has finished yet.", has: (s) => s === "Evaluated" || s === "Closed" },
];

const EVENT_WORDS: Record<string, string> = {
  opened: "Opened", link: "Opened a link", done: "Done", skipped: "Not needed", undone: "Undid", approved: "Said yes",
  changed: "Changed and sent", declined: "Said no", sign_requested: "Asked the agent to sign", moved: "Moved",
  decided: "Decided", reviewed: "Reviewed a new business",
};

const waited = (s: number) => (s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 172800 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} days`);

export default async function Agent() {
  const user = await requireUser();
  const { data, error } = await db().from("enquiries").select("*, businesses(name, suburb)").order("updated_at", { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as Row[];
  const [{ data: events }, { data: answers }] = await Promise.all([
    db().from("todo_events").select("at, by, event, item_kind, agent_kind, title, waited_seconds, business_id, detail").order("at", { ascending: false }).limit(40),
    db().from("agent_lessons").select("answer"),
  ]);
  const said = (a: string) => (answers ?? []).filter((r) => r.answer === a).length;

  return (
    <Shell user={user} active="/agent">
      <h1>Agent</h1>
      <p className="lede">Who is working, what each agent did last, and anything Maia found wrong. Every run is on <Link href="/log?only=runs">the Log</Link>.</p>
      {user === "Chen" ? <p><Link className="btn" href="/next">Check the next moves (on trial)</Link></p> : null}
      <div className="stack">
        <AgentTeam />
        <details className="card more">
          <summary><h2 style={{ display: "inline" }}>The enquiries</h2> <span className="lsub">
            {GROUPS.map((g) => `${g.title.toLowerCase()} ${rows.filter((row) => g.has(row.status)).length}`).join(" · ")}</span></summary>
        {GROUPS.map((group) => {
          const items = rows.filter((row) => group.has(row.status));
          return (
            <section key={group.title}>
              <h3>{group.title}{items.length ? ` (${items.length})` : ""}</h3>
              {items.length ? (
                <div className="list">
                  {items.map((row) => (
                    <Link className="row" key={row.id} href={link(row.business_id)}>
                      <span className="c1"><span className="ltitle">{row.businesses?.name}</span><span className="lsub">{row.businesses?.suburb}</span></span>
                      <span className="c2"><span className={statusClass(row.status)}>{row.status}</span></span>
                      <span className="c3 lsub">{row.detail}</span>
                      <span className="c5 lsub">{when(row.updated_at)}</span>
                    </Link>
                  ))}
                </div>
              ) : <p className="lsub">{group.empty}</p>}
            </section>
          );
        })}
        </details>
        <details className="card more">
          <summary><h2 style={{ display: "inline" }}>Learning log</h2> <span className="lsub">what Tom answered, for teaching the agents</span></summary>
        <section>
          <p className="lsub">Every answer and tap on the To do list is kept, for teaching the agents, and so is every Right or Not right on an agent&apos;s card. So far Tom said yes {said("yes")} times, changed the email {said("changed")} times and said no {said("no")} times. The agents read these before they write, including why a task was marked Not needed. When the deal tracker closes a task itself, it says why here too.</p>
          {events?.length ? (
            <div className="list">
              {events.map((e, i) => (
                <Link className="row" key={i} href={e.business_id ? link(e.business_id) : "/"}>
                  <span className="c1"><span className="ltitle">{EVENT_WORDS[e.event] ?? e.event}</span><span className="lsub">{e.by} · {e.item_kind}{e.agent_kind ? ` (${e.agent_kind})` : ""}</span></span>
                  <span className="c3 lsub">{e.title}{(e.detail as { why?: string } | null)?.why ? <><br /><b>Why:</b> {(e.detail as { why: string }).why}</> : null}</span>
                  <span className="c5 lsub">{when(e.at)}{e.waited_seconds != null ? ` · waited ${waited(e.waited_seconds)}` : ""}</span>
                </Link>
              ))}
            </div>
          ) : <p className="lsub">Nothing yet. It fills up as Tom uses the To do list.</p>}
        </section>
        </details>
      </div>
    </Shell>
  );
}
