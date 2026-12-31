import Link from "next/link";
import { Ban, ChevronDown } from "lucide-react";
import { sendPassEmails, tidyPassed } from "@/lib/actions";
import { db, link, nameOf, PASSED } from "@/lib/db";
import { compose } from "@/lib/drafts";
import { type PassEmail, passReport, sendable } from "@/lib/pass-report";
import { type HistoryRow, saidPass } from "@/lib/said-pass";
import { tone } from "@/lib/stage-look";
import { Closable } from "./closable";
import { Orb } from "./orb";
import { RefreshWhile } from "./refresh-while";
import { SaveButton } from "./save-button";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Perth" });
const DAY = 864e5;
const JUST_SENT = 10 * 60_000; // long enough to see it worked

/** The pass emails that are waiting (a month back), on their way, or went a few minutes ago, one a business.
 * Finished work leaves by itself (Tom, 29 Dec: "this is already done and still stays on the Dashboard"). */
export async function passEmails(): Promise<(PassEmail & { name: string })[]> {
  const { data } = await db().from("drafts").select("id, business_id, status, send, recipients, body, sent_at, made_at").in("template", ["pass", "gone"])
    .in("status", ["proposed", "queued", "sending", "failed", "sent"]).gte("made_at", new Date(Date.now() - 30 * DAY).toISOString()).order("id", { ascending: false });
  const recent = new Date(Date.now() - JUST_SENT).toISOString();
  const seen = new Set<string>();
  const rows = ((data ?? []) as PassEmail[]).filter((d) => !seen.has(d.business_id) && Boolean(seen.add(d.business_id)))
    .filter((d) => d.status !== "sent" || (d.sent_at ?? "") > recent);
  if (!rows.length) return [];
  const { data: deals } = await db().from("tracking").select("business_id, display_name, businesses(name)").in("business_id", rows.map((d) => d.business_id)).eq("stage", PASSED).is("archived_at", null);
  const names = new Map(((deals ?? []) as unknown as { business_id: string; display_name: string | null; businesses: { name: string } | null }[]).map((t) => [t.business_id, nameOf(t.businesses ?? { name: t.business_id }, t)]));
  return rows.filter((d) => names.has(d.business_id)).map((d) => ({ ...d, name: names.get(d.business_id)! }));
}

const SAY: Record<string, string> = { proposed: "Ready", queued: "On its way", sending: "Going now", sent: "Sent" };

/** Maia on the pass emails: one line saying what's true now, and the list inside. Folds itself away once he's pressed. */
export function PassEmails({ rows }: { rows: (PassEmail & { name: string })[] }) {
  const report = passReport(rows);
  if (!report) return null;
  const card = (
    <section className={`card pc pc-${report.state}`} id="passes" aria-label="Pass emails">
      {report.state === "sending" ? <RefreshWhile seconds={5} /> : report.state === "done" ? <RefreshWhile seconds={60} /> : null}
      <div className="pc-top">
        <Orb size={40} busy={report.state === "sending"} />
        <div className="pc-words" role="status"><b>{report.title}</b><span>{report.line}</span></div>
        {report.ready.length ? (
          <form action={sendPassEmails}>{report.ready.map((id) => <input key={id} type="hidden" name="draft" value={id} />)}
            <SaveButton busy="Sending…">{report.ready.length === 1 ? "Send it" : `Send all ${report.ready.length}`}</SaveButton></form>
        ) : null}
      </div>
      <details className="pc-more">
        <summary>See {rows.length === 1 ? "it" : `all ${rows.length}`}<ChevronDown aria-hidden="true" /></summary>
        <ul>
          {rows.map((d) => (
            <li key={d.id}>
              <Link href={link(d.business_id)}>{d.name}</Link>
              {d.status === "proposed" || d.status === "failed" ? <Link className="btn" href={d.status === "failed" ? `${link(d.business_id)}#actions` : `/?compose=${d.id}#passes`} scroll={false}>{d.status === "failed" ? "Check it" : sendable(d) ? "Read it" : "Finish it"}</Link>
                : <span className={`pc-state ${d.status}`}>{SAY[d.status]}</span>}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
  return report.state === "done" ? <Closable id={`passes:${Math.max(...rows.map((r) => r.id))}`}>{card}</Closable> : card;
}

type Said = Awaited<ReturnType<typeof saidPassOn>>[number];

/** The deals still on the list although Tom typed that he's passing, with his words. */
export async function saidPassOn(deals: { id: string; name: string; stage: string }[]) {
  if (!deals.length) return [];
  const { data } = await db().from("activity").select("business_id, who, text, at").in("business_id", deals.map((d) => d.id)).in("who", ["Tom", "Chen"])
    .gte("at", new Date(Date.now() - 60 * DAY).toISOString()).order("at", { ascending: false }).limit(1000);
  const said = saidPass((data ?? []) as HistoryRow[]);
  if (!said.length) return [];
  const { data: sent } = await db().from("mail").select("business_id, sent_at").in("business_id", said.map((s) => s.id)).eq("incoming", false);
  return said.map((s) => ({ ...s, deal: deals.find((x) => x.id === s.id)!, wrote: (sent ?? []).some((m) => m.business_id === s.id && m.sent_at > s.at) }));
}

/**
 * "You said pass on these": deals still on the list although Tom typed that he's passing. Closed to one line with one
 * button that says all it does: they move to Passed and his Not for us email goes to each broker. A broker who heard
 * from Tom since then gets no second email. Inside: his own words, the email, and Pass or Keep it one by one.
 */
export async function PassTidy({ rows }: { rows: Said[] }) {
  if (!rows.length) return null;
  const fields = (r: Said) => (
    <><input type="hidden" name="deal" value={r.id} /><input type="hidden" name={`said:${r.id}`} value={r.words} /><input type="hidden" name={`email:${r.id}`} value={r.wrote ? "no" : "yes"} /></>
  );
  const toWrite = rows.filter((r) => !r.wrote);
  const example = toWrite.length ? await compose(toWrite[0].id, "pass").then((c) => c.body).catch(() => null) : null;
  const many = rows.length > 1;
  return (
    <section className="card pc" id="tidy" aria-labelledby="tidy-title">
      <div className="pc-top">
        <span className="pc-icon" aria-hidden="true"><Ban /></span>
        <div className="pc-words"><b id="tidy-title">You said pass on {many ? `these ${rows.length}` : "this one"}</b>
          <span>{toWrite.length ? `I'll move ${many ? "them" : "it"} to Passed and send ${toWrite.length === 1 ? "the broker" : `${toWrite.length} brokers`} your Not for us email.` : `I'll move ${many ? "them" : "it"} to Passed. The brokers already heard from you.`}</span></div>
        {many ? <form action={tidyPassed}>{rows.map((r) => <span key={r.id} hidden>{fields(r)}</span>)}
          <SaveButton busy="Passing…">{toWrite.length ? `Pass and email all` : `Pass on all ${rows.length}`}</SaveButton></form> : null}
      </div>
      <details className="pc-more" open={!many}>
        <summary>See {many ? `all ${rows.length}` : "it"}<ChevronDown aria-hidden="true" /></summary>
        {example ? <details className="pc-mail"><summary>Read the email</summary><p>{example}</p></details> : null}
        <ul className="tidy-list">
          {rows.map((r) => (
            <li key={r.id} style={{ "--tone": tone(r.deal.stage) } as React.CSSProperties}>
              <span className="tidy-deal">
                <Link href={link(r.id)}>{r.deal.name}</Link>
                <span>&ldquo;{r.words}&rdquo;</span>
                <small>{r.who}, {day(r.at)}{r.wrote ? ". You've written to them since, so no new email." : ""}</small>
              </span>
              <span className="tidy-two">
                <form action={tidyPassed}>{fields(r)}<input type="hidden" name="do" value="one" /><SaveButton className="btn passbtn">Pass</SaveButton></form>
                <form action={tidyPassed}>{fields(r)}<input type="hidden" name="do" value="keep" /><SaveButton className="btn">Keep it</SaveButton></form>
              </span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
