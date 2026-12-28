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
};

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** The small line under an answer. Null when there's nothing true to say. */
export function lookedLine(l: DeskAsk["looked"]): string | null {
  if (!l) return null;
  const read = l.deals ? `Read ${many(l.deals, "deal")}${l.emails ? ` and ${many(l.emails, "email")}` : ""}` : "Read the whole desk";
  return `${read}${l.checked ? `. Checked by a second agent${l.fixed ? `, ${many(l.fixed, "thing")} fixed` : ""}` : ""}`;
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

export function addAsk(list: DeskAsk[], text: string, by: string, now: Date): DeskAsk[] {
  const clean = text.replace(/\s+/g, " ").trim().slice(0, 500);
  if (!clean) return list;
  return [...list, { id: now.getTime(), text: clean, by, at: now.toISOString(), status: "new" as const }].slice(-KEEP_ASKS);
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
