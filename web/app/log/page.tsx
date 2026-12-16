import Link from "next/link";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { db, link, STAGES, when } from "@/lib/db";
import { draftStats } from "@/lib/outcomes";
import { stageTimes } from "@/lib/steps";
import { DEFAULT_TEMPLATES } from "@/lib/templates";
import { StoryCard } from "@/components/story-card";
import { AGENT_ICON, latestStories } from "@/lib/stories";

export const dynamic = "force-dynamic";

type Entry = { at: string; who: string | null; kind: string; what: string; detail: string | null; business?: string | null; name?: string; agent?: string | null };

const KINDS: Record<string, string> = { run: "Agent run", error: "Error", problem: "Problem", "sign-in": "Sign-in", email: "Email copier", action: "Did" };

/** Everything that happened on the desk, newest first: what Chen and Tom did, and anything that went wrong. */
export default async function Log({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const only = (await searchParams).only;
  const [{ data: events }, { data: actions }] = await Promise.all([
    only === "runs"
      ? db().from("app_log").select("at, who, kind, what, detail, path").eq("path", "agent").order("at", { ascending: false }).limit(300)
      : db().from("app_log").select("at, who, kind, what, detail, path").neq("kind", "run").order("at", { ascending: false }).limit(200),
    only === "problems" || only === "stories" || only === "runs" ? Promise.resolve({ data: [] }) : db().from("activity").select("at, who, agent, text, business_id, businesses(name)").order("at", { ascending: false }).limit(200),
  ]);
  const entries: Entry[] = [
    ...((events ?? []) as Entry[]).filter((e) => only !== "problems" || e.kind === "error" || e.kind === "problem"),
    ...((actions ?? []) as unknown as { at: string; who: string; agent: string | null; text: string; business_id: string; businesses: { name: string } | null }[])
      .map((a) => ({ at: a.at, who: a.agent ? null : a.who, agent: a.agent, kind: "action", what: a.text, detail: null, business: a.business_id, name: a.businesses?.name })),
  ].filter((e) => only !== "stories").sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 250);
  const stories = only === "stories" ? await latestStories(40, 1500) : [];
  const storyNames = new Map<string, string>();
  if (stories.length) {
    const ids = [...new Set(stories.map((st) => st.businessId))];
    const [{ data: bs }, { data: ts }] = await Promise.all([
      db().from("businesses").select("id, name").in("id", ids),
      db().from("tracking").select("business_id, display_name").in("business_id", ids),
    ]);
    for (const b of bs ?? []) storyNames.set(b.id, ts?.find((t) => t.business_id === b.id)?.display_name || b.name);
  }
  const now = Date.now();
  const problems = (events ?? []).filter((e) => e.kind === "error" || e.kind === "problem").length;
  const [{ data: draftRows }, { data: moves }] = await Promise.all([
    db().from("drafts").select("template, status, outcome, similarity, in_gmail_at, replied_at"),
    db().from("activity").select("business_id, at, text").like("text", "Moved to %").order("at").limit(5000),
  ]);
  const stats = draftStats(draftRows ?? [], new Date().toISOString());
  const times = stageTimes(moves ?? []);

  return (
    <Shell user={user} active="/log">
      <h1>Log</h1>
      <p className="lede">What Chen and Tom did on the desk, and anything that went wrong, newest first.</p>
      {stats.length || Object.keys(times).length ? (
        <details className="card more" style={{ marginBottom: 16 }}>
          <summary><h2 style={{ display: "inline" }}>How the deal buttons are doing</h2></summary>
          {stats.length ? (
            <div style={{ overflowX: "auto" }}><table className="mini">
              <thead><tr><th>Email</th><th>Drafted</th><th>Sent as it was</th><th>Edited</th><th>Kept</th><th>Not sent</th><th>Replied</th><th>Waiting</th><th>Refused</th></tr></thead>
              <tbody>{stats.map((s) => (
                <tr key={s.template}><td>{DEFAULT_TEMPLATES[s.template]?.name ?? s.template}</td><td>{s.made}</td><td>{s.as_is}</td><td>{s.edited}</td>
                  <td>{s.kept != null ? `${Math.round(s.kept * 100)}%` : ""}</td><td>{s.not_sent}</td><td>{s.replied}</td><td>{s.waiting}</td><td>{s.failed}</td></tr>
              ))}</tbody>
            </table></div>
          ) : <p className="lsub">No drafts yet.</p>}
          <p className="lsub">Edited most of the time: rewrite the template from Tom&apos;s edits. Often not sent: the button comes at the wrong moment. Few replies: change or drop it.</p>
          {Object.keys(times).length ? (
            <p className="lsub">Typical days in each stage: {STAGES.filter((st) => times[st]).map((st) => `${st} ${times[st].median} (${times[st].count})`).join(" · ")}</p>
          ) : null}
        </details>
      ) : null}
      <nav className="stagestrip" aria-label="Show">
        <Link href="/log" className={only ? "chip" : "chip on"}>Everything</Link>
        <Link href="/log?only=stories" className={only === "stories" ? "chip on" : "chip"}>What the agents did, step by step</Link>
        <Link href="/log?only=problems" className={only === "problems" ? "chip on" : "chip"}>Problems {problems}</Link>
      </nav>
      {only === "stories" ? (
        <div className="stories wide">
          {stories.map((st) => <StoryCard key={st.key} story={st} now={now} name={storyNames.get(st.businessId) ?? st.businessId} />)}
        </div>
      ) : null}
      <div className="list">
        {entries.map((e, i) => (
          <div className={e.kind === "error" || e.kind === "problem" ? "row logrow bad" : "row logrow"} key={i}>
            <span className="c5 lsub">{when(e.at)} {new Date(e.at).toLocaleTimeString("en-AU", { timeZone: "Australia/Perth", hour: "2-digit", minute: "2-digit" })}</span>
            <span className="c2"><span className="tag">{e.agent ? `${e.agent === e.who ? "🙋" : AGENT_ICON[e.agent] ?? "🤖"} ${e.agent}` : KINDS[e.kind] ?? e.kind}</span></span>
            <span className="c1">
              <span className="ltitle">{e.who ? `${e.who}: ` : ""}{e.what}</span>
              {e.business ? <Link className="lsub" href={link(e.business)}>{e.name ?? e.business}</Link> : null}
              {e.detail ? <span className="lsub logdetail">{e.detail}</span> : null}
            </span>
          </div>
        ))}
      </div>
      {!entries.length && !stories.length ? <p className="note">Nothing here yet.</p> : null}
    </Shell>
  );
}
