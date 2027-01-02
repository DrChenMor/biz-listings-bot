/**
 * How a task looks on the To do list: its group (for the filter), colour, tag, a short title, the broker's verdict for
 * documents read, a one-tap action, and what the tick means. Pure, so the tests run it straight in Node.
 */
import { asksOutcome } from "./happened.ts";
import { headline, type Waiting } from "./waiting.ts";

export type Tone = "violet" | "pink" | "mint" | "orange" | "grey";
export type Group = "daily" | "decide" | "email" | "sign" | "read" | "reply" | "other";
export const GROUPS: { group: Group; label: string }[] = [
  { group: "daily", label: "Every day" }, { group: "decide", label: "Your decisions" }, { group: "email", label: "Emails to approve" }, { group: "sign", label: "To sign" }, { group: "read", label: "To read" },
  { group: "reply", label: "Replies and follow-ups" }, { group: "other", label: "Other" },
];

export type TodoMeta = {
  group: Group; tone: Tone; tag: string; title: string; sub: string | null;
  verdict: { text: string; tone: Tone } | null;
  /** A button on the card: a link, or (expand) one that opens the card to read it there. */
  quick: { label: string; href: string; outside: boolean; expand?: boolean } | null;
  /** none: the task has its own answer (an email to approve); done: a tick; next: "I've done it" makes the agent move. */
  check: "none" | "done" | "next";
  agentKind: string | null;
  /** A task someone typed: kept for himself, or given to the agents. */
  holder?: "him" | "agents";
  /** The exact words for a listing's form, to read (read_send) or copy (send_form). */
  message?: string;
};

const VERDICTS: [RegExp, string, Tone][] = [
  [/^pass/i, "Pass", "pink"], [/worth a closer look/i, "Worth a closer look", "mint"], [/need more information/i, "Need more info", "orange"],
];

const RECOMMEND: Record<string, [string, Tone]> = {
  meet: ["Agent says: meet", "mint"], bundle: ["Agent says: deal bundle", "mint"], more_info: ["Agent says: ask for more", "orange"], pass: ["Agent says: pass", "pink"],
};

const LINK_WORDS: Record<string, string> = { form: "Open the listing's form", nda: "Open the form", booking: "Book a call", documents: "Open the documents" };

export function todoMeta(w: Waiting, dealHref: string, threadHref: string | null = null): TodoMeta {
  const base = { sub: null, verdict: null, quick: null, check: "done" as const, agentKind: null, title: headline(w) };
  switch (w.kind) {
    case "proposal":
      return { ...base, group: "email", tone: "violet", tag: "Email to approve", title: w.question, sub: w.to ? `To ${w.to}` : "Add the broker's email",
        check: "none", quick: { label: "Read and send", href: `?compose=${w.draft}`, outside: false } };
    case "docs":
      return { ...base, group: "read", tone: "mint", tag: "Documents arrived", sub: w.files.join(", "),
        quick: threadHref ? { label: "Open in Gmail", href: threadHref, outside: true } : null };
    case "reply":
      return { ...base, group: "reply", tone: "orange", tag: "Reply", quick: threadHref ? { label: "Open in Gmail", href: threadHref, outside: true } : null };
    case "follow":
      return { ...base, group: "reply", tone: "orange", tag: "Follow-up", check: "done" };
    case "meeting":
      return { ...base, group: "other", tone: "violet", tag: "Meeting" };
    case "draft":
      return { ...base, group: "email", tone: "grey", tag: w.failed ? "Draft failed" : "Draft in Gmail" };
    case "ask": {
      const agentKind = w.payload && "kind" in w.payload ? String((w.payload as { kind?: unknown }).kind ?? "") || null : null;
      const links = w.payload?.links ?? [];
      if (agentKind === "decide") {
        const r = w.payload?.recommend ?? "more_info";
        return { ...base, group: "decide", tone: "violet", tag: "Your call", title: w.title, sub: w.detail, agentKind, check: "none",
          verdict: { text: RECOMMEND[r][0], tone: RECOMMEND[r][1] }, quick: { label: "Read the review", href: `${dealHref}#documents`, outside: false, expand: true } };
      }
      if (agentKind === "meeting_notes") {
        return { ...base, group: "decide", tone: "violet", tag: "After the meeting", title: w.title, sub: w.detail, agentKind, check: "none" as const,
          quick: { label: "Add your notes", href: `${dealHref}#meeting`, outside: false } };
      }
      if (agentKind === "which_deal") {
        return { ...base, group: "other", tone: "orange", tag: "Which business?", title: w.title, sub: w.detail, agentKind };
      }
      if (agentKind === "download") {
        return { ...base, group: "read", tone: "orange", tag: "Download needed", title: w.title, sub: w.detail, agentKind,
          quick: links[0] ? { label: "Open the link", href: links[0].url, outside: true } : null };
      }
      if (agentKind === "send_form") {
        return { ...base, group: "reply", tone: "orange", tag: "Send it yourself", title: w.title, sub: w.detail, agentKind, message: w.payload?.message,
          quick: links[0] ? { label: "Open the listing's form", href: links[0].url, outside: true } : null };
      }
      if (agentKind === "read_send") {
        return { ...base, group: "reply", tone: "violet", tag: "Read before it goes", title: w.title, sub: w.detail, agentKind, message: w.payload?.message,
          quick: links[0] ? { label: "Open the listing", href: links[0].url, outside: true } : null };
      }
      if (agentKind === "calendar_add") {
        return { ...base, group: "other", tone: "mint", tag: "Calendar", title: w.title, sub: w.detail, agentKind };
      }
      if (agentKind === "read_failed") return { ...base, group: "other", tone: "pink", tag: "The agent is stuck", title: w.title, sub: w.detail, agentKind };
      const read = /^Documents read:\s*(.+?)\.?\s*(Check the summary)?\.?$/i.exec(w.title);
      if (read) {
        const v = VERDICTS.find(([re]) => re.test(read[1]));
        return { ...base, group: "read", tone: "mint", tag: "Documents read", title: "Read the agent's summary", sub: w.detail, agentKind,
          verdict: v ? { text: v[1], tone: v[2] } : { text: read[1], tone: "grey" }, quick: { label: "Summary", href: `${dealHref}#documents`, outside: false } };
      }
      const nda = links.find((l) => l.purpose === "nda");
      const first = nda ?? links[0];
      const quick = first ? { label: LINK_WORDS[first.purpose] ?? first.label, href: first.url, outside: true }
        // A call: the card asks how it went, instead of a bare tick.
        : asksOutcome(w.title) ? { label: "What happened?", href: `${dealHref}#actions`, outside: false, expand: true } : null;
      if (agentKind === "nda" || nda || w.payload?.nda_url) {
        // No link to sign on: the signed file is dropped on the open card.
        const drop = agentKind === "nda" && !nda && !w.payload?.nda_url ? { label: "Drop it here", href: `${dealHref}#actions`, outside: false, expand: true } : quick;
        return { ...base, group: "sign", tone: "pink", tag: "Sign", title: w.title, sub: w.detail, agentKind, quick: drop, check: agentKind === "nda" ? "next" : "done" };
      }
      if (w.payload?.own) return { ...base, holder: "him", group: "other", tone: "mint", tag: `${w.payload.told?.by ?? w.by}'s own task`, title: w.title, sub: w.detail, agentKind, quick };
      if (w.by === "Agent") return { ...base, group: "reply", tone: "orange", tag: "Your move", title: w.title, sub: w.detail, agentKind, quick };
      // The task router's answer on Tom's own task: the agents have it, or it's his (its note says why).
      const routed = (w.payload ?? {}) as Record<string, unknown>;
      const tag = routed.why_not ? `Added by ${w.by} · yours to do` : routed.routed ? `Added by ${w.by} · with the agents` : `Added by ${w.by} · the agents pick it up in a few minutes`;
      return { ...base, holder: routed.why_not ? "him" : "agents", group: "other", tone: "grey", tag, title: w.title, sub: w.detail, agentKind, quick };
    }
  }
}

/** "5 min ago", "3 h ago", "2 days ago", or the date. Worked out on the server, so the page shows the same text everywhere. */
export function ago(iso: string, now: number): string {
  const t = Date.parse(iso.length === 10 ? `${iso}T00:00:00+08:00` : iso);
  if (!Number.isFinite(t)) return "";
  const minutes = Math.max(0, Math.round((now - t) / 60000));
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  const days = Math.round(minutes / 1440);
  if (days < 14) return days === 1 ? "yesterday" : `${days} days ago`;
  return new Date(t).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Perth" });
}
