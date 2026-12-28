import { after, NextResponse } from "next/server";
import { runInboxAgentIfDue } from "@/lib/inbox-agent";
import { db } from "@/lib/db";
import { wakeAgentsIfDue } from "@/lib/github";
import { logEvent } from "@/lib/log";
import { keyIsRight } from "@/lib/mail";
import { tomsSignature, withSignature } from "@/lib/signature";

export const dynamic = "force-dynamic";

// Room for the inbox agent, which copies attachments after the answer goes back.
export const maxDuration = 120;

/** The drafts waiting to go into Tom's Gmail, oldest first, for the Apps Script's makeDrafts (every 5 minutes). */
export async function GET(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return NextResponse.json({ error: "Wrong key" }, { status: 401 });
  // This call comes every 5 minutes, so it's the agents' heartbeat too (every 30 minutes; never blocks the drafts).
  await wakeAgentsIfDue().catch(() => {});
  // And the inbox agent's: it files the new emails' attachments and tidies Gmail, after this answer has gone back.
  after(() => runInboxAgentIfDue().catch(() => {}));
  // The signed NDA is never handed out: the copier can't attach its file (lib/nda-actions.ts sends it).
  // Claimed as they're handed out (queued -> sending), so the website's "send now" and the script never both send one.
  const { data: waiting } = await db().from("drafts").select("id").eq("status", "queued").neq("template", "nda_signed").order("made_at").limit(20);
  const ids = (waiting ?? []).map((d) => d.id);
  const { data, error } = ids.length
    ? await db().from("drafts").update({ status: "sending", claimed_at: new Date().toISOString() }).in("id", ids).eq("status", "queued")
      .select("id, recipients, subject, body, thread_id, send")
    : { data: [], error: null };
  if (error) {
    await logEvent("error", "The drafts list couldn't be read", error.message, null, "/api/drafts");
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  // Tom's signature goes on as they leave: Gmail adds it only to emails written in Gmail itself.
  const signature = data?.length ? await tomsSignature().catch(() => null) : null;
  return NextResponse.json({ drafts: (data ?? []).map((d) => ({ id: d.id, to: d.recipients, subject: d.subject, body: withSignature(d.body ?? "", signature),
    thread_id: d.thread_id, send: d.send === true })) });
}
