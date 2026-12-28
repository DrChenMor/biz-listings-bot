import { X } from "lucide-react";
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
  const [{ data: woke }, { data: inboxProblem }, stories, { data: enquiries }, { data: senderRan }] = await Promise.all([
    db().from("settings").select("value").eq("key", "agents_woken_at").maybeSingle(),
    db().from("settings").select("value").eq("key", "inbox_agent_problem").maybeSingle(),
    latestStories(12),
    db().from("enquiries").select("status, sent_at").in("status", ["Queued", "Sending", "Needs you", "Stopped", "Sent"]),
    db().from("app_log").select("at").eq("path", "agent").eq("who", "Sender").eq("kind", "run").order("at", { ascending: false }).limit(1),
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

  // Each half hour it starts by writing a line, then stays on the queue until the next one. No line, so it isn't watching.
  const watching = senderRan?.[0] ? now - Date.parse(senderRan[0].at) < 32 * 60_000 : false;
  const sender = `${sentToday} sent today · ${waiting} waiting · ${watching ? "watching now" : `next ${nextSenderRun(now)}`}`;
  return (
    <details className="agentsnow noprint">
      <summary>
        <span className="an-pill">
          <span className={fresh ? "an-dot" : "an-dot late"} aria-hidden="true" />
          Agents{last ? ` · checked ${ago(last, now)}` : ""}{waiting ? ` · ${waiting} to send` : ""}
        </span>
        <span className="an-close" role="img" aria-label="Close"><X aria-hidden="true" /></span>
      </summary>
      <aside className="an-panel" aria-label="What the agents are doing">
        <header className="an-top">
          <h2>Agents</h2>
          <p>What they did last and what&apos;s next. Open any line for more.</p>
        </header>
        <div className="an-agents">
          <details className="an-agent">
            <summary><span className={fresh ? "an-dot" : "an-dot late"} aria-hidden="true" /><b>In the cloud</b>
              <span className="an-sum">{last ? `checked ${ago(last, now)}` : "not yet"}</span><span className="sr-arrow" aria-hidden="true">›</span></summary>
            <p>Every 30 minutes they read new email and documents, track each deal, and queue follow-ups and first enquiries.</p>
          </details>
          <details className="an-agent">
            <summary><span className={stuck ? "an-dot late" : "an-dot"} aria-hidden="true" /><b>Sender, on the Mac</b>
              <span className="an-sum">{sender}</span><span className="sr-arrow" aria-hidden="true">›</span></summary>
            <p>From 8am to 8pm it watches the queue and fills in the listing sites&apos; enquiry forms, one after the other, as they come.
              {stuck ? <> <Link href="/agent">{stuck} need you</Link> (a security check or a form it couldn&apos;t finish).</> : null}</p>
          </details>
          <details className="an-agent">
            <summary><span className={inboxProblem?.value ? "an-dot late" : "an-dot"} aria-hidden="true" /><b>Margaret</b> <span className="an-sub">inbox secretary</span>
              <span className="an-sum">{inboxProblem?.value ? "paused" : "every 5 minutes"}</span><span className="sr-arrow" aria-hidden="true">›</span></summary>
            <p>Reads each broker email, tells you only what needs you, saves the documents into the deal&apos;s Drive folder for the
              document reader, and tidies Gmail.
              {inboxProblem?.value ? <span className="an-problem"> Paused: {/Gmail API/.test(inboxProblem.value)
                ? "the Gmail API is switched off in the website's Google Cloud project. Chen can switch it on."
                : inboxProblem.value}</span> : null}</p>
          </details>
        </div>
        {stories.length ? (
          <>
            <p className="an-head">What they&apos;re working on</p>
            <div className="stories">
              {stories.map((st) => <StoryCard key={st.key} story={st} now={now} name={nameOf(st.businessId).slice(0, 48)} compact />)}
            </div>
          </>
        ) : null}
        <p className="an-foot"><Link href="/log?only=stories">Everything they did, step by step</Link> · <Link href="/agent">The agent page</Link></p>
      </aside>
    </details>
  );
}
