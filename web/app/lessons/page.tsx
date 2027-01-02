import Link from "next/link";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { addRule, changeRule, correctLesson, forgetLesson, setRule } from "@/lib/brain-actions";
import { db, link, nameOf } from "@/lib/db";

export const dynamic = "force-dynamic";

type Rule = { id: number; agent: string; rule: string; status: string; why: string | null; made_by: string | null; made_at: string };
type Lesson = {
  id: number; business_id: string | null; kind: string; question: string | null; answer: string; before: string | null; after: string | null;
  note: string | null; decided_by: string | null; at: string; correction: string | null; ignored: boolean;
};

const AGENTS: [string, string][] = [["all", "Every agent"], ["Mail sorter", "Mail sorter"], ["Reply reader", "Reply reader"],
  ["Reply writer", "Reply writer"], ["NDA check", "NDA checker"], ["Document reader", "Document reader"], ["Deal analyst", "Deal analyst"],
  ["Deal tracker", "Deal tracker"], ["Meeting analyst", "After-meeting agent"]];
const AGENT_NAME = Object.fromEntries(AGENTS);
const WHO_LEARNS: Record<string, string> = { reply: "Reply writer", continue: "Deal analyst", wording: "Reply writer" };
const ANSWER: Record<string, Record<string, string>> = {
  reply: { yes: "You said yes to its email", no: "You said no to its email", changed: "You changed its email before sending" },
  wording: { yes: "You said leave it out", no: "You said keep it" },
  continue: { yes: "You went ahead", no: "You passed", more: "You asked for more first" },
};
const when = (at: string) => new Date(at).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Perth" });

function AgentSelect({ value }: { value: string }) {
  return (
    <select className="input brain-agent" name="agent" defaultValue={value} aria-label="Which agent">
      {AGENTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  );
}

export default async function Lessons() {
  const user = await requireUser();
  const [{ data: ruleRows }, { data: lessonRows }, { data: skipped }] = await Promise.all([
    db().from("agent_rules").select("*").in("status", ["active", "proposed", "off"]).order("made_at", { ascending: false }),
    db().from("agent_lessons").select("*").order("at", { ascending: false }).limit(80),
    db().from("todo_events").select("at, by, title, business_id, detail").eq("event", "skipped").neq("by", "Agent").order("at", { ascending: false }).limit(30),
  ]);
  const rules = (ruleRows ?? []) as Rule[];
  const lessons = (lessonRows ?? []) as Lesson[];
  const notes = (skipped ?? []).filter((s) => (s.detail as { why?: string } | null)?.why);
  const ids = [...new Set([...lessons.map((l) => l.business_id), ...notes.map((n) => n.business_id)].filter(Boolean))] as string[];
  const [{ data: bs }, { data: ts }] = ids.length
    ? await Promise.all([db().from("businesses").select("id, name").in("id", ids), db().from("tracking").select("business_id, display_name").in("business_id", ids)])
    : [{ data: [] }, { data: [] }];
  const name = (id: string | null) => {
    const b = (bs ?? []).find((x) => x.id === id);
    return b ? nameOf(b, (ts ?? []).find((t) => t.business_id === id) ?? null) : null;
  };
  const proposed = rules.filter((r) => r.status === "proposed");
  const own = rules.filter((r) => r.status !== "proposed");

  return (
    <Shell user={user} active="/lessons">
      <h1>Lessons</h1>
      <p className="lede">What the agents learned from you, and the rules they follow. Correct anything they got wrong: they read this before every move.</p>

      {proposed.length ? (
        <section className="card brain-proposed">
          <h2>The coach noticed {proposed.length === 1 ? "a pattern" : `${proposed.length} patterns`}</h2>
          <p className="lsub">Once a week the coach reads your answers and suggests rules. Nothing changes until you say yes.</p>
          {proposed.map((r) => (
            <div key={r.id} className="brain-rule">
              <form action={changeRule} className="brain-edit">
                <input type="hidden" name="id" value={r.id} />
                <textarea className="input" name="rule" defaultValue={r.rule} rows={2} aria-label="The rule" />
                <div className="brain-row">
                  <AgentSelect value={r.agent} />
                  {r.why ? <span className="lsub">From: {r.why}</span> : null}
                  <button type="submit" className="btn primary">Make it a rule</button>
                </div>
              </form>
              <form action={setRule} className="brain-inline">
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="status" value="declined" />
                <button type="submit" className="brain-link">No, don&apos;t make it a rule</button>
              </form>
            </div>
          ))}
        </section>
      ) : null}

      <section className="card" id="rules">
        <h2>Rules the agents follow</h2>
        <p className="lsub">In your words. A rule for every agent, or for one. They come before anything else the agent knows.</p>
        {own.length ? own.map((r) => (
          <details key={r.id} className={`brain-rule ${r.status === "off" ? "off" : ""}`}>
            <summary>
              <span className="brain-chip">{AGENT_NAME[r.agent] ?? r.agent}</span>
              <span className="brain-text">{r.rule}</span>
              {r.status === "off" ? <span className="brain-off">Off</span> : null}
            </summary>
            <form action={changeRule} className="brain-edit">
              <input type="hidden" name="id" value={r.id} />
              <textarea className="input" name="rule" defaultValue={r.rule} rows={2} aria-label="The rule" />
              <div className="brain-row">
                <AgentSelect value={r.agent} />
                <button type="submit" className="btn primary">Save</button>
                <span className="lsub">By {r.made_by ?? "you"}, {when(r.made_at)}</span>
              </div>
            </form>
            <form action={setRule} className="brain-inline">
              <input type="hidden" name="id" value={r.id} />
              <input type="hidden" name="status" value={r.status === "off" ? "active" : "off"} />
              <button type="submit" className="brain-link">{r.status === "off" ? "Turn it back on" : "Turn it off"}</button>
            </form>
          </details>
        )) : <p className="lsub">No rules yet. Add one below, or make one from a lesson.</p>}
        <form action={addRule} className="brain-add">
          <textarea className="input" name="rule" rows={2} placeholder="e.g. Never ask a broker for the owner's phone number before the NDA is signed" aria-label="New rule" required />
          <div className="brain-row">
            <AgentSelect value="all" />
            <button type="submit" className="btn primary">Add the rule</button>
          </div>
        </form>
      </section>

      <section className="card" id="learned">
        <h2>What they learned from you</h2>
        <p className="lsub">Each answer you give is a lesson. If an agent took the wrong thing from it, correct it or tell it to forget it.</p>
        {lessons.length ? (
          <ul className="brain-list">
            {lessons.map((l) => (
              <li key={l.id} className={`brain-lesson ${l.ignored ? "forgot" : ""}`}>
                <div className="brain-head">
                  <span className="brain-chip">{AGENT_NAME[WHO_LEARNS[l.kind] ?? ""] ?? l.kind}</span>
                  <b>{ANSWER[l.kind]?.[l.answer] ?? l.answer}</b>
                  {l.business_id && name(l.business_id) ? <Link href={link(l.business_id)} className="lsub">{name(l.business_id)}</Link> : null}
                  <span className="lsub">{l.decided_by ?? ""} · {when(l.at)}</span>
                  {l.ignored ? <span className="brain-off">Forgotten</span> : null}
                </div>
                {l.question ? <p className="brain-q">&ldquo;{l.question}&rdquo;</p> : null}
                {l.note ? <p className="lsub">{l.note}</p> : null}
                {l.answer === "changed" && l.before && l.after ? (
                  <div className="brain-diff">
                    <div><span className="lsub">The agent wrote</span><p>{l.before.slice(0, 600)}</p></div>
                    <div><span className="lsub">You sent</span><p>{l.after.slice(0, 600)}</p></div>
                  </div>
                ) : null}
                {l.correction ? <p className="brain-corr">You corrected it: {l.correction}</p> : null}
                <div className="brain-row">
                  <details className="brain-fix">
                    <summary className="btn ghost">{l.correction ? "Change the correction" : "Correct it"}</summary>
                    <form action={correctLesson}>
                      <input type="hidden" name="id" value={l.id} />
                      <textarea className="input" name="correction" rows={2} defaultValue={l.correction ?? ""} required
                        placeholder="What the agent should learn from this, e.g. I passed because of the lease, not the price" aria-label="Your correction" />
                      <button type="submit" className="btn primary">Save the correction</button>
                    </form>
                  </details>
                  <details className="brain-fix">
                    <summary className="btn ghost">Make it a rule</summary>
                    <form action={addRule}>
                      <textarea className="input" name="rule" rows={2} required aria-label="The rule"
                        defaultValue={l.correction ?? (l.note && !l.note.startsWith("The analyst said") ? l.note : "")} placeholder="The rule, in your words" />
                      <input type="hidden" name="why" value={`From your answer on ${when(l.at)}`} />
                      <div className="brain-row"><AgentSelect value={WHO_LEARNS[l.kind] ?? "all"} /><button type="submit" className="btn primary">Add the rule</button></div>
                    </form>
                  </details>
                  <form action={forgetLesson}>
                    <input type="hidden" name="id" value={l.id} />
                    <input type="hidden" name="ignored" value={l.ignored ? "no" : "yes"} />
                    <button type="submit" className="brain-link">{l.ignored ? "Learn from it again" : "Forget it"}</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="lsub">Nothing yet: your yes, no and changes to the agents&apos; work show up here.</p>}
      </section>

      {notes.length ? (
        <section className="card">
          <h2>Tasks you said weren&apos;t needed</h2>
          <p className="lsub">Every agent reads these, so it stops making the same kind of task.</p>
          <ul className="brain-list">
            {notes.map((n, i) => (
              <li key={i} className="brain-lesson">
                <div className="brain-head">
                  <b>{n.title}</b>
                  {n.business_id && name(n.business_id) ? <Link href={link(n.business_id)} className="lsub">{name(n.business_id)}</Link> : null}
                  <span className="lsub">{n.by} · {when(n.at)}</span>
                </div>
                <p className="lsub">Why: {(n.detail as { why: string }).why}</p>
                <details className="brain-fix">
                  <summary className="btn ghost">Make it a rule</summary>
                  <form action={addRule}>
                    <textarea className="input" name="rule" rows={2} required aria-label="The rule" placeholder="e.g. Don't make a task for a broker site's welcome email" />
                    <input type="hidden" name="why" value={`From a task you marked not needed on ${when(n.at)}`} />
                    <div className="brain-row"><AgentSelect value="all" /><button type="submit" className="btn primary">Add the rule</button></div>
                  </form>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Shell>
  );
}
