/**
 * What Tom types in "Tell the agents" on Today: a question about the desk, a standing order, or a task for one deal.
 * Kept as JSON in settings ("desk_asks"); Maia, the general manager (bizbot/broker/manager.py), answers each on its next run.
 * Pure, so the rules can be tested.
 */
export type DeskAsk = {
  id: number; text: string; by: string; at: string;
  status: "new" | "answered" | "rule" | "task" | "failed";
  answer?: string; answered_at?: string; business_id?: string;
  /** The deals Maia's answer names, as links. */
  deals?: string[];
  /** What she really read for it, counted by her code, and whether a second agent checked the answer. */
  looked?: { deals: number; emails: number; checked: boolean; fixed: number };
  /** Where he was when he asked, so "this one" means what was in front of him. */
  here?: { page: string; business?: string };
};

/** The pages Maia knows by name. Anything else a form sends is dropped. */
export const PAGES: Record<string, string> = {
  "/": "Dashboard", "/find": "Find", "/pipeline": "Pipeline", "/templates": "Templates", "/agent": "Agent", "/lessons": "Lessons", "/ai": "AI spend", "/sources": "Sources", "/log": "Log",
};

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/**
 * Her work, for the small closed row under an answer: one line, and inside it a step for each thing that really happened.
 * Null when there's nothing true to say.
 */
export function herWork(l: DeskAsk["looked"]): { line: string; steps: string[] } | null {
  if (!l) return null;
  const read = l.deals ? [`Read ${many(l.deals, "deal")} in full`, ...(l.emails ? [`Read ${many(l.emails, "email")}`] : [])] : ["Read the whole desk"];
  const steps = [...read, ...(l.checked ? ["A second agent checked the answer"] : []), ...(l.checked && l.fixed ? [`Fixed ${many(l.fixed, "thing")} it found`] : [])];
  return { line: l.deals ? `Read ${many(l.deals, "deal")}${l.emails ? ` and ${many(l.emails, "email")}` : ""}` : "Read the whole desk", steps };
}

export type Starter = { label: string; ask: string };

/**
 * The starter buttons under her message box. Each comes from the cards on the Dashboard right now, so its count is true,
 * and is about businesses Maia reads (never the new listings, which she doesn't see). A quiet desk has none.
 */
export function starters(cards: { name: string; stage: string | null; group: string; who: string }[]): Starter[] {
  const deals = cards.filter((c) => c.stage && c.stage !== "Passed");
  const mine = deals.filter((c) => c.group === "you");
  const theirs = deals.filter((c) => c.who === "The broker" || c.who === "The seller").length;
  const top = mine[0]?.name.split(",")[0].trim();
  return [
    ...(mine.length > 1 ? [{ label: `${mine.length} need me. Which first?`, ask: `${mine.length} businesses need me. Which one should I do first, and why?` }] : []),
    ...(theirs ? [{ label: `Waiting on ${theirs}. Who to chase?`, ask: `We're waiting to hear back on ${theirs} ${theirs === 1 ? "business" : "businesses"}. Who should we chase first?` }] : []),
    ...(top ? [{ label: `What's next for ${top}?`, ask: `What's the next step for ${top}?` }] : []),
  ];
}

export const KEEP_ASKS = 30;

export function parseAsks(value: string | null | undefined): DeskAsk[] {
  try {
    const list = JSON.parse(value || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function addAsk(list: DeskAsk[], text: string, by: string, now: Date, here?: DeskAsk["here"]): DeskAsk[] {
  const clean = text.replace(/\s+/g, " ").trim().slice(0, 500);
  if (!clean) return list;
  return [...list, { id: now.getTime(), text: clean, by, at: now.toISOString(), status: "new" as const, ...(here ? { here } : {}) }].slice(-KEEP_ASKS);
}

/** The cloud agents run at 7 and 37 past each hour (.github/workflows/agent-replies.yml), and right away when asked. */
export function nextCloudRun(now: number): string {
  const perth = new Date(now + 8 * 3600_000);
  let h = perth.getUTCHours(), m = perth.getUTCMinutes();
  const next = m < 7 ? 7 : m < 37 ? 37 : 67;
  if (next === 67) { h = (h + 1) % 24; m = 7; } else m = next;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h >= 12 ? "pm" : "am"}`;
}

/** The receipt under each ask: what happens to it, in plain words. */
export function receipt(a: DeskAsk, now: number): string {
  switch (a.status) {
    case "new": return `Got it. Maia answers in a few minutes (by ${nextCloudRun(now)} at the latest).`;
    case "rule": return a.answer ?? "A rule every agent follows from now on.";
    case "task": return a.answer ?? "Handed to the agents on the deal.";
    case "failed": return a.answer ?? "Couldn't read it. Try again in a few minutes.";
    default: return a.answer ?? "";
  }
}
