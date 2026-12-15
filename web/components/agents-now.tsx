import Link from "next/link";
import { db, link } from "@/lib/db";
import { ago } from "@/lib/todo-meta";

/** When the sender on the Mac runs (com.dealdesk.agent-send.plist), Perth time. */
const SENDER_HOURS = [10, 14, 18];
const SENDER_MINUTE = 10;

function nextSenderRun(now: number): string {
  const perth = new Date(now + 8 * 3600_000);
  const minutes = perth.getUTCHours() * 60 + perth.getUTCMinutes();
  const hour = SENDER_HOURS.find((h) => h * 60 + SENDER_MINUTE > minutes);
  const label = (h: number) => `${h > 12 ? h - 12 : h}:${String(SENDER_MINUTE).padStart(2, "0")}${h >= 12 ? "pm" : "am"}`;
  return hour === undefined ? `tomorrow ${label(SENDER_HOURS[0])}` : label(hour);
}

/**
 * The corner box: what the agents did last and when they run next, so Tom can see they're working without asking.
 * Streams in after the page, so it never slows a page down.
 */
export async function AgentsNow() {
  const now = Date.now();
  const dayStart = new Date(new Date(now + 8 * 3600_000).toISOString().slice(0, 10) + "T00:00:00+08:00").toISOString();
  const [{ data: woke }, { data: done }, { data: enquiries }] = await Promise.all([
    db().from("settings").select("value").eq("key", "agents_woken_at").maybeSingle(),
    db().from("activity").select("business_id, at, text").eq("who", "Agent").order("at", { ascending: false }).limit(8),
    db().from("enquiries").select("status, sent_at").in("status", ["Queued", "Sending", "Needs you", "Stopped", "Sent"]),
  ]);
  const ids = [...new Set((done ?? []).map((a) => a.business_id).filter(Boolean))];
  const [{ data: names }, { data: shown }] = ids.length
    ? await Promise.all([
      db().from("businesses").select("id, name").in("id", ids),
      db().from("tracking").select("business_id, display_name").in("business_id", ids),
    ])
    : [{ data: [] }, { data: [] }];
  const nameOf = (id: string) => shown?.find((t) => t.business_id === id)?.display_name || names?.find((b) => b.id === id)?.name || "a business";

  const last = woke?.value ?? done?.[0]?.at ?? null;
  const fresh = last ? now - Date.parse(last) < 45 * 60_000 : false;
  const count = (s: string[]) => (enquiries ?? []).filter((e) => s.includes(e.status)).length;
  const waiting = count(["Queued", "Sending"]);
  const stuck = count(["Needs you", "Stopped"]);
  const sentToday = (enquiries ?? []).filter((e) => e.status === "Sent" && e.sent_at && e.sent_at >= dayStart).length;

  return (
    <details className="agentsnow noprint">
      <summary>
        <span className={fresh ? "an-dot" : "an-dot late"} aria-hidden="true" />
        Agents{last ? ` · checked ${ago(last, now)}` : ""}{waiting ? ` · ${waiting} to send` : ""}
      </summary>
      <div className="an-panel">
        <p className="an-line"><b>In the cloud, every 30 minutes:</b> they read new email and documents, track each deal, and queue follow-ups and first enquiries.
          {last ? ` Last check ${ago(last, now)}.` : ""}</p>
        <p className="an-line"><b>On the Mac, at 10am, 2pm and 6pm:</b> the sender fills in the listing sites&apos; enquiry forms.
          {` ${sentToday} sent today, ${waiting} waiting, next at ${nextSenderRun(now)}.`}
          {stuck ? <> <Link href="/agent">{stuck} need you</Link> (a security check or a form it couldn&apos;t finish).</> : null}</p>
        {done?.length ? (
          <>
            <p className="an-head">What they did last</p>
            <ul className="an-list">
              {done.map((a, i) => (
                <li key={i}>
                  <span className="an-when">{ago(a.at, now)}</span>
                  {a.business_id ? <Link href={link(a.business_id)}>{nameOf(a.business_id).slice(0, 48)}</Link> : null}
                  <span className="an-text">{a.text.length > 140 ? `${a.text.slice(0, 140)}…` : a.text}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <p className="an-foot"><Link href="/agent">The agent page</Link> · <Link href="/log">Full log</Link></p>
      </div>
    </details>
  );
}
