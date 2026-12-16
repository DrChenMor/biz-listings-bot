import { db } from "@/lib/db";
import { ago } from "@/lib/todo-meta";
import { TEAM } from "@/lib/agent-team-data";
import { BrainMap, type Live } from "@/components/brain-map";

const BRAIN = { cheap: "Cheap AI", strong: "Strong AI", deep: "Strong AI, thinks harder", none: "No AI" };

export async function AgentTeam() {
  const since = new Date();
  since.setUTCDate(1);
  since.setUTCHours(0, 0, 0, 0);
  const [{ data: runs }, { count: lessons }, { data: steps }, { data: answers }] = await Promise.all([
    db().from("ai_runs").select("helper, cost_usd").gte("at", since.toISOString()).eq("status", "ok").limit(5000),
    db().from("agent_lessons").select("id", { count: "exact", head: true }),
    db().from("activity").select("agent, text, at").not("agent", "is", null).order("at", { ascending: false }).limit(600),
    db().from("agent_lessons").select("kind, answer").limit(5000),
  ]);
  const now = Date.now();
  const lastStep = (name: string) => (steps ?? []).find((s) => s.agent === name);
  const said = (names: (string | undefined)[], answer: string) => (answers ?? []).filter((l) => names.includes(l.kind) && l.answer === answer).length;
  const used = (helper?: string) => (runs ?? []).filter((r) => r.helper === helper);
  const total = (runs ?? []).reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0);
  const live: Live = Object.fromEntries([
    ...TEAM.map((a) => [a.name, lastStep(a.logs ?? a.name)] as const),
  ].filter(([, s]) => s).map(([name, s]) => [name, { text: s!.text.length > 140 ? `${s!.text.slice(0, 140)}…` : s!.text, ago: ago(s!.at, now), fresh: now - Date.parse(s!.at) < 3600_000 }]));
  return (
    <section className="team">
      <h2>The agent team: one brain</h2>
      <p className="lsub">
        Like a brain: the senses read what comes in, the thinking part weighs it, the action part writes and sends, and Maia
        runs them all. None of them calls another. Each writes what it did on the desk, the brain&apos;s memory in the middle,
        and the next one picks it up. Whatever needs you lands on your list on Today.
      </p>
      <BrainMap live={live} />
      <details className="team-more">
        <summary className="plain dark">Each agent in detail</summary>
      <p className="lsub">
        Small agents with one job each. They pass work to each other through the desk and ask you when they aren&apos;t sure.
        Every step they take shows as a card on the deal, in the Agents panel and on the Log. Press Right or Not right on any card
        and the agent learns from it: {lessons ?? 0} answers so far, with your &quot;not needed&quot; notes. AI this month: ${total.toFixed(2)}.
      </p>
      <ul className="team-grid">
        {TEAM.map((a) => {
          const mine = used(a.helper);
          const did = lastStep(a.logs ?? a.name);
          const names = [a.name, a.helper, a.logs];
          const right = said(names, "yes"), wrong = said(names, "no");
          const cost = mine.reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0);
          return (
            <li key={a.name} className="team-card">
              <div className="team-top">
                <span className="team-icon" aria-hidden="true">{a.icon}</span>
                <b>{a.name}</b>
                <span className={`team-brain team-${a.brain}`}>{BRAIN[a.brain]}</span>
              </div>
              <p className="team-when">🕒 {a.when}</p>
              <p>{a.job}</p>
              {did ? <p className="team-did"><b>Last:</b> {did.text.length > 120 ? `${did.text.slice(0, 120)}…` : did.text} <span>· {ago(did.at, now)}</span></p> : null}
              <dl>
                <dt>Reads</dt><dd>{a.reads}</dd>
                <dt>Asks you</dt><dd>{a.asks}</dd>
              </dl>
              {a.helper || right || wrong ? <span className="team-use">{a.helper ? (mine.length ? `${mine.length} runs this month · $${cost.toFixed(2)}` : "No runs this month") : ""}
                {right || wrong ? `${a.helper ? " · " : ""}you said right ${right}, not right ${wrong}` : ""}</span> : null}
            </li>
          );
        })}
      </ul>
      </details>
    </section>
  );
}
