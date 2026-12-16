/**
 * How each agent is doing, for the Agents tab: from its own run log (one line a run, written by every agent since
 * 17 Dec), its last step on a deal, and a few heartbeats (Margaret's 5-minute run, the email copier's last email).
 * Pure, so the tests can run it.
 */
export type AgentState = "ok" | "idle" | "broke" | "waiting";
export type Health = { state: AgentState; ago: string | null; text: string; at: string | null };
export type Run = { at: string; ok: boolean; what: string };

// How long each agent may go without a run before it looks asleep (minutes). "on call" agents run only when there's
// work for them (an NDA to sign, a link to fetch), so a quiet one is waiting, not asleep.
const EVERY: Record<string, number | "on call" | "mac"> = {
  Margaret: 30, "Link fetcher": "on call", "NDA checker": "on call", Sender: "mac", Coach: 24 * 60,
};
const CLOUD = 90; // the cloud runs every 30 minutes; GitHub sometimes skips one

export function ago(at: string, now: number): string {
  const m = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}

/** The Mac Sender works 8am to 8pm Perth. */
const macHours = (now: number) => {
  const h = Number(new Date(now).toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Australia/Perth" }));
  return h >= 8 && h < 20;
};

export function agentHealth(name: string, run: Run | undefined, step: { at: string; text: string } | undefined, now: number,
  heartbeat?: string | null): Health {
  const times = [run?.at, step?.at, heartbeat ?? undefined].filter(Boolean) as string[];
  const at = times.sort().pop() ?? null;
  const text = (run && (!step || run.at >= step.at) ? run.what.replace(new RegExp(`^${name}: `), "") : step?.text) ?? "";
  if (run && !run.ok && (!step || run.at >= step.at)) return { state: "broke", ago: ago(run.at, now), text: text || "broke on its last run", at: run.at };
  const every = EVERY[name] ?? CLOUD;
  if (!at) return { state: every === "on call" ? "waiting" : "idle", ago: null, text: every === "on call" ? "waits until there's work for it" : "no run recorded yet", at: null };
  const minutes = (now - Date.parse(at)) / 60_000;
  if (every === "on call") return { state: minutes < 24 * 60 ? "ok" : "waiting", ago: ago(at, now), text, at };
  if (every === "mac") return { state: !macHours(now) || minutes < CLOUD ? "ok" : "idle", ago: ago(at, now), text: text + (!macHours(now) ? " (sleeps 8pm to 8am)" : ""), at };
  return { state: minutes < every + 5 ? "ok" : "idle", ago: ago(at, now), text, at };
}

export const STATE_WORDS: Record<AgentState, string> = { ok: "Working", idle: "Quiet too long", broke: "Broke", waiting: "Waiting for work" };
