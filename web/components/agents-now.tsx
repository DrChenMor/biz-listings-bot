import Link from "next/link";
import { db, link } from "@/lib/db";
import { ago } from "@/lib/todo-meta";
import { latestStories } from "@/lib/stories";
import { StoryCard } from "@/components/story-card";

/** The sender's pulses on the Mac (com.dealdesk.agent-send.plist): 5 and 35 past each hour, 8am to 7:35pm, Perth. */
const FIRST_HOUR = 8, LAST_HOUR = 19, MINUTES = [5, 35];

function nextSenderRun(now: number): string {
  const perth = new Date(now + 8 * 3600_000);
  const at = perth.getUTCHours() * 60 + perth.getUTCMinutes();
  const runs = [];
  for (let h = FIRST_HOUR; h <= LAST_HOUR; h++) for (const m of MINUTES) runs.push(h * 60 + m);
  const next = runs.find((r) => r > at);
  const label = (r: number) => { const h = Math.floor(r / 60); return `${h > 12 ? h - 12 : h}:${String(r % 60).padStart(2, "0")}${h >= 12 ? "pm" : "am"}`; };
  return next === undefined ? `tomorrow ${label(runs[0])}` : label(next);
}

/**
 * The corner box: what the agents did last and when they run next, so Tom can see they're working without asking.
 * Streams in after the page, so it never slows a page down.
 */
export async function AgentsNow() {
  const now = Date.now();
  const dayStart = new Date(new Date(now + 8 * 3600_000).toISOString().slice(0, 10) + "T00:00:00+08:00").toISOString();
  const [{ data: woke }, { data: inboxProblem }, stories, { data: enquiries }] = await Promise.all([
    db().from("settings").select("value").eq("key", "agents_woken_at").maybeSingle(),
    db().from("settings").select("value").eq("key", "inbox_agent_problem").maybeSingle(),
    latestStories(5),
    db().from("enquiries").select("status, sent_at").in("status", ["Queued", "Sending", "Needs you", "Stopped", "Sent"]),
  ]);
  const ids = [...new Set(stories.map((s) => s.businessId))];
  const [{ data: names }, { data: shown }] = ids.length
    ? await Promise.all([
      db().from("businesses").select("id, name").in("id", ids),
      db().from("tracking").select("business_id, display_name").in("business_id", ids),
    ])
    : [{ data: [] }, { data: [] }];
  const nameOf = (id: string) => shown?.find((t) => t.business_id === id)?.display_name || names?.find((b) => b.id === id)?.name || "a business";

  const last = woke?.value ?? stories[0]?.at ?? null;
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
        <p className="an-line"><b>On the Mac, every 30 minutes from 8am to 8pm:</b> the sender fills in the listing sites&apos; enquiry forms, 2 at a time, each to a different site.
          {` ${sentToday} sent today, ${waiting} waiting, next around ${nextSenderRun(now)}.`}
          {stuck ? <> <Link href="/agent">{stuck} need you</Link> (a security check or a form it couldn&apos;t finish).</> : null}</p>
        <p className="an-line"><b>The inbox agent, every 5 minutes:</b> files each broker email&apos;s attachments into the deal&apos;s Drive folder, hands them to the document reader, and tidies Gmail.
          {inboxProblem?.value ? <span className="an-problem"> Paused: {/Gmail API/.test(inboxProblem.value)
            ? "the Gmail API is switched off in the website's Google Cloud project. Chen can switch it on."
            : inboxProblem.value}</span> : null}</p>
        {stories.length ? (
          <>
            <p className="an-head">What they&apos;re working on</p>
            <div className="stories">
              {stories.map((st) => <StoryCard key={st.key} story={st} now={now} name={nameOf(st.businessId).slice(0, 48)} compact />)}
            </div>
          </>
        ) : null}
        <p className="an-foot"><Link href="/agent">The agent page</Link> · <Link href="/log">Full log</Link></p>
      </div>
    </details>
  );
}
