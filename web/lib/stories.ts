/**
 * Stories: the agents' steps grouped by what they were about (an email, Tom's task, an enquiry, the documents), so
 * the desk shows "Email from Jo, 3 files: filed → saved 3 files → read → reply waiting for you" instead of loose lines.
 * Steps come from activity rows with a story (see bizbot/broker/database.py log, lib/inbox-agent.ts step).
 */
import { db } from "./db";

export type StepState = "done" | "working" | "waiting" | "stuck";
export type Step = { agent: string; text: string; state: StepState; at: string; person: boolean };
export type Story = { key: string; businessId: string; title: string; kind: string; steps: Step[]; state: StepState; at: string };

/** Each agent's picture, so a row of steps reads at a glance. */
export const AGENT_ICON: Record<string, string> = {
  "Inbox agent": "📥", Margaret: "📥", "Mail sorter": "📬", "Reply reader": "👀", "Reply writer": "✍️", "Document reader": "📄",
  "Deal analyst": "🧠", Sender: "📨", "Sent check": "🔎", "Follow-ups": "⏰", Starter: "🚀", "Task router": "🔀", Tracker: "🧭", "Deal tracker": "🧭",
  "NDA signer": "🖊️", "After-meeting agent": "🤝", Coach: "🎓",
};

const KIND: Record<string, string> = { mail: "Email", task: "Your task", enquiry: "Enquiry", docs: "Documents", start: "Enquiry" };

export const STATE_WORDS: Record<StepState, string> = { done: "Done", working: "Working on it", waiting: "Waiting for you", stuck: "Stuck" };

type Row = { business_id: string; at: string; who: string | null; agent: string | null; text: string; story: string | null; story_title: string | null; state: string | null };

export function group(rows: Row[]): Story[] {
  const byKey = new Map<string, Story>();
  for (const r of [...rows].sort((a, b) => a.at.localeCompare(b.at))) {
    if (!r.story) continue;
    const key = `${r.business_id}|${r.story}`;
    let s = byKey.get(key);
    if (!s) {
      const kind = r.story.split(":")[0];
      s = { key, businessId: r.business_id, title: r.story_title || KIND[kind] || "Agent work", kind: KIND[kind] ?? "Agent work", steps: [], state: "done", at: r.at };
      byKey.set(key, s);
    }
    if (!s.title || s.title === s.kind) s.title = r.story_title || s.title;
    s.steps.push({ agent: r.agent || r.who || "Agent", text: r.text, state: (r.state as StepState) || "done", at: r.at,
      person: Boolean(r.who && r.who !== "Agent") });
    s.at = r.at;
  }
  for (const s of byKey.values()) {
    // The story stands where its last step left it; an earlier "working" is settled by any later step.
    // Tom's or Chen's own 👍 / "not right" is a note on the story, not where it stands.
    s.state = ([...s.steps].reverse().find((x) => !x.person) ?? s.steps.at(-1)!).state;
  }
  return [...byKey.values()].sort((a, b) => b.at.localeCompare(a.at));
}

const COLS = "business_id, at, who, agent, text, story, story_title, state";

/** The picture for a step: the agent's, or a hand for Tom and Chen. */
export const iconFor = (s: Step) => (s.person ? "🙋" : AGENT_ICON[s.agent] ?? "🤖");

/** One deal's stories, newest first. */
export async function storiesFor(businessId: string, limit = 8): Promise<Story[]> {
  const { data } = await db().from("activity").select(COLS).eq("business_id", businessId).not("story", "is", null)
    .order("at", { ascending: false }).limit(200);
  return group((data ?? []) as Row[]).slice(0, limit);
}

/** The latest stories across the desk, for the corner box and the Log. */
export async function latestStories(limit = 6, rows = 300): Promise<Story[]> {
  const { data } = await db().from("activity").select(COLS).not("story", "is", null).order("at", { ascending: false }).limit(rows);
  return group((data ?? []) as Row[]).slice(0, limit);
}
