/**
 * What happened to each draft once it was in Gmail: sent as it was, sent with Tom's edits, or left unsent. The email
 * copier sees Tom's sent email in the thread, and this compares the two. No imports, so the tests run it in Node.
 */

/** A draft left in Gmail this long counts as not sent. */
export const NOT_SENT_AFTER_DAYS = 14;
/** Sent emails at least this close to the draft count as sent as is. */
const AS_IS = 0.97;

/** An email's own words: no quoted earlier emails, no case or spacing differences. */
export function cleanBody(text: string): string {
  const lines: string[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    if (/^\s*On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message/i.test(line) || /^From: .+/.test(line) && lines.length) break;
    if (/^\s*>/.test(line)) continue;
    lines.push(line);
  }
  return lines.join(" ").toLowerCase().replace(/\s+/g, " ").trim();
}

/** How much of a stays in b, by words in the same order: 1 is the same, 0 shares nothing. */
export function similarity(a: string, b: string): number {
  const x = a.split(" ").filter(Boolean);
  const y = b.split(" ").filter(Boolean);
  if (!x.length && !y.length) return 1;
  if (!x.length || !y.length) return 0;
  let prev = new Array(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    const row = new Array(y.length + 1).fill(0);
    for (let j = 1; j <= y.length; j++) row[j] = x[i - 1] === y[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]);
    prev = row;
  }
  return Math.round((2 * prev[y.length] / (x.length + y.length)) * 100) / 100;
}

export function draftOutcome(draft: string, sent: string): { outcome: "as_is" | "edited"; similarity: number } {
  const score = similarity(cleanBody(draft), cleanBody(sent));
  return { outcome: score >= AS_IS ? "as_is" : "edited", similarity: score };
}

export type DraftRow = {
  template: string; status: string; outcome: string | null; similarity: number | null; in_gmail_at: string | null; replied_at: string | null;
};

export type TemplateStats = {
  template: string; made: number; waiting: number; as_is: number; edited: number; not_sent: number; failed: number; replied: number;
  /** On average, how much of the draft stayed in what Tom sent. */
  kept: number | null;
};

export function draftStats(rows: DraftRow[], now: string): TemplateStats[] {
  const by = new Map<string, TemplateStats & { scores: number[] }>();
  const stale = Date.parse(now) - NOT_SENT_AFTER_DAYS * 864e5;
  for (const r of rows) {
    const s = by.get(r.template) ?? { template: r.template, made: 0, waiting: 0, as_is: 0, edited: 0, not_sent: 0, failed: 0, replied: 0, kept: null, scores: [] };
    s.made++;
    if (r.status === "failed") s.failed++;
    else if (r.status === "sent") {
      if (r.outcome === "as_is") s.as_is++;
      else s.edited++;
      if (r.similarity != null) s.scores.push(r.similarity);
      if (r.replied_at) s.replied++;
    } else if (r.status === "not_sent" || (r.status === "in_gmail" && r.in_gmail_at && Date.parse(r.in_gmail_at) < stale)) s.not_sent++;
    else if (r.status === "queued" || r.status === "in_gmail") s.waiting++;
    by.set(r.template, s);
  }
  return [...by.values()].map(({ scores, ...s }) => ({
    ...s, kept: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : null,
  }));
}
