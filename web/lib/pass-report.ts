/**
 * What the pass card says after Tom passes on several businesses: what Maia is doing with the Not for us emails right
 * now, from the emails themselves (never a guess). Pure, so the tests can run it.
 */
export type PassEmail = { id: number; business_id: string; status: string; send: boolean | null; recipients: string[] | null; body: string | null; sent_at: string | null };
export type PassState = "ask" | "sending" | "done" | "stuck";
export type PassReport = { state: PassState; title: string; line: string; ready: number[]; blocked: number[] };

/** Ready to go as it is: it has someone to go to, and no gap left to fill in. */
export const sendable = (d: Pick<PassEmail, "recipients" | "body">) =>
  Boolean(d.recipients?.length && d.body?.trim()) && !/\[[^\]]*\]|\{\{[^}]*\}\}/.test(d.body ?? "");

const emails = (n: number) => `${n} pass ${n === 1 ? "email" : "emails"}`;
const brokers = (n: number) => (n === 1 ? "the broker" : `${n} brokers`);

/** Emails that are waiting, on their way, or went today. Null when there's nothing to say. */
export function passReport(rows: PassEmail[]): PassReport | null {
  const waiting = rows.filter((d) => d.status === "proposed");
  const ready = waiting.filter(sendable).map((d) => d.id), blocked = waiting.filter((d) => !sendable(d)).map((d) => d.id);
  const going = rows.filter((d) => (d.status === "queued" && d.send) || d.status === "sending").length;
  const failed = rows.filter((d) => d.status === "failed").length;
  const sent = rows.filter((d) => d.status === "sent").length;
  const also = blocked.length && (going || ready.length) ? ` ${blocked.length} more ${blocked.length === 1 ? "needs" : "need"} a look first.` : "";
  if (going) return { state: "sending", ready, blocked, title: `I'm sending your pass email to ${brokers(going + sent)}. Thanks!`, line: `${sent} of ${going + sent} gone so far.${also}` };
  if (ready.length) return { state: "ask", ready, blocked, title: `${emails(ready.length)} written. Shall I send ${ready.length === 1 ? "it" : "them all"}?`, line: `The ${ready.length === 1 ? "business is" : "businesses are"} already in Passed. Nothing goes until you say yes.${also}` };
  if (blocked.length || failed) {
    const n = blocked.length + failed;
    return { state: "stuck", ready, blocked, title: `${emails(n)} ${n === 1 ? "needs" : "need"} you`, line: "No broker's address, a gap to fill in, or it didn't go. Open it to finish it." };
  }
  if (sent) return { state: "done", ready, blocked, title: `Done. Your pass email went to ${brokers(sent)}.`, line: "All in Passed, nothing left for you here." };
  return null;
}
