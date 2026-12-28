import type { CSSProperties } from "react";
import { LOBES, NODES } from "@/lib/agent-map";
import { db } from "@/lib/db";
import { ago } from "@/lib/todo-meta";
import { TEAM } from "@/lib/agent-team-data";
import { BrainMap, type Live } from "@/components/brain-map";
import { agentHealth, STATE_WORDS, type Health, type Run } from "@/lib/agent-health";
import { DevTasks, type DevTask } from "@/components/dev-tasks";

type Problem = { key: string; kind: "code" | "ops" | "stuck"; agent: string; what: string };
const parse = <T,>(value: string | null | undefined, empty: T): T => { try { return (JSON.parse(value ?? "") as T) ?? empty; } catch { return empty; } };

const BRAIN = { cheap: "Cheap AI", strong: "Strong AI", deep: "Strong AI, thinks harder", none: "No AI" };

export async function AgentTeam() {
  const since = new Date();
  since.setUTCDate(1);
  since.setUTCHours(0, 0, 0, 0);
  const [{ data: runs }, { count: lessons }, { data: steps }, { data: answers }, { data: agentRuns }, { data: kept }, { data: lastMail }, { data: lastLink }] = await Promise.all([
    db().from("ai_runs").select("helper, cost_usd").gte("at", since.toISOString()).eq("status", "ok").limit(5000),
    db().from("agent_lessons").select("id", { count: "exact", head: true }),
    db().from("activity").select("agent, text, at").not("agent", "is", null).order("at", { ascending: false }).limit(600),
    db().from("agent_lessons").select("kind, answer").limit(5000),
    db().from("app_log").select("who, kind, what, at").eq("path", "agent").order("at", { ascending: false }).limit(800),
    db().from("settings").select("key, value").in("key", ["desk_health", "dev_tasks", "coder", "inbox_agent_at"]),
    db().from("mail").select("saved_at").order("saved_at", { ascending: false }).limit(1),
    db().from("link_saves").select("done_at").not("done_at", "is", null).order("done_at", { ascending: false }).limit(1),
  ]);
  const now = Date.now();
  const lastStep = (name: string) => (steps ?? []).find((s) => s.agent === name);
  const setting = (key: string) => (kept ?? []).find((k) => k.key === key)?.value ?? null;
  const lastRun = new Map<string, Run>();
  for (const r of agentRuns ?? []) if (r.who && !lastRun.has(r.who)) lastRun.set(r.who, { at: r.at, ok: r.kind === "run", what: r.what });
  const heartbeat: Record<string, string | null | undefined> = {
    Margaret: setting("inbox_agent_at"), "Email copier": lastMail?.[0]?.saved_at, "Link fetcher": lastLink?.[0]?.done_at,
  };
  const health = new Map<string, Health>(TEAM.map((a) => {
    // The link fetcher runs in Tom's Gmail script: its sign of life is the last file it saved, not the reader's steps.
    const step = a.name === "Link fetcher" ? (heartbeat["Link fetcher"] ? { at: heartbeat["Link fetcher"]!, text: "saved a linked file to the deal's Drive folder" } : undefined)
      : lastStep(a.logs ?? a.name);
    return [a.name, agentHealth(a.name, lastRun.get(a.name), step ?? undefined, now, heartbeat[a.name])];
  }));
  const checkup = parse<{ at?: string; problems?: Problem[] }>(setting("desk_health"), {});
  const tasks = parse<DevTask[]>(setting("dev_tasks"), []).filter((t) => ["new", "coding", "pr", "failed", "nofix"].includes(t.status)).slice(-8).reverse();
  const counts = { ok: 0, idle: 0, broke: 0, waiting: 0 };
  for (const h of health.values()) counts[h.state]++;
  const said = (names: (string | undefined)[], answer: string) => (answers ?? []).filter((l) => names.includes(l.kind) && l.answer === answer).length;
  const used = (helper?: string) => (runs ?? []).filter((r) => r.helper === helper);
  const total = (runs ?? []).reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0);
  const live: Live = Object.fromEntries(TEAM.map((a) => {
    const h = health.get(a.name)!;
    return [a.name, { text: h.text.length > 140 ? `${h.text.slice(0, 140)}…` : h.text, ago: h.ago, fresh: Boolean(h.at && now - Date.parse(h.at) < 3600_000 && h.state === "ok"), state: h.state }];
  }));
  return (
    <section className="team">
      <div className="health card" id="health">
        <div className="health-top">
          <h2>How the agents are doing</h2>
          <span className="lsub">{counts.ok} working{counts.broke ? ` · ${counts.broke} broke` : ""}{counts.idle ? ` · ${counts.idle} quiet too long` : ""}{counts.waiting ? ` · ${counts.waiting} waiting for work` : ""}
            {checkup.at ? ` · Maia checked ${ago(checkup.at, now)}` : " · Maia's first check-up comes with the next cloud run"}</span>
        </div>
        <ul className="health-grid">
          {TEAM.map((a) => {
            const h = health.get(a.name)!;
            const part = NODES.find((n) => n.id === a.name)?.lobe ?? "outside";
            return (
              <li key={a.name} className={`hchip ${h.state}`} style={{ "--tone": LOBES[part].color } as CSSProperties} title={`${a.name}: ${STATE_WORDS[h.state]}. ${h.text}`}>
                <span className="hchip-icon" aria-hidden="true">{a.icon}</span>
                <span className="hchip-body"><b>{a.name}</b><span className="hchip-text">{h.text || "nothing to do"}</span></span>
                <span className="hchip-state"><i aria-hidden="true" /> {h.ago ?? STATE_WORDS[h.state]}</span>
              </li>
            );
          })}
        </ul>
        {checkup.problems?.length ? (
          <div className="health-problems">
            <h3>Maia found</h3>
            <ul>{checkup.problems.map((p) => <li key={p.key} className={`hp-${p.kind}`}><b>{p.agent}:</b> {p.what}</li>)}</ul>
          </div>
        ) : checkup.at ? <p className="lsub">Maia found nothing stuck on her last check-up.</p> : null}
        <DevTasks tasks={tasks} coderOn={setting("coder") === "on"} />
      </div>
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
        Every step they take shows as a card on the deal, in the Agents panel and on the Log. Give any card a thumbs up or down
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
