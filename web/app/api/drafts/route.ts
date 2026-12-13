import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { keyIsRight } from "@/lib/mail";

export const dynamic = "force-dynamic";

/** The drafts waiting to go into Tom's Gmail, oldest first, for the Apps Script's makeDrafts (every 5 minutes). */
export async function GET(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return NextResponse.json({ error: "Wrong key" }, { status: 401 });
  const { data, error } = await db().from("drafts").select("id, recipients, subject, body, thread_id, send")
    .eq("status", "queued").order("made_at").limit(20);
  if (error) {
    await logEvent("error", "The drafts list couldn't be read", error.message, null, "/api/drafts");
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ drafts: (data ?? []).map((d) => ({ id: d.id, to: d.recipients, subject: d.subject, body: d.body, thread_id: d.thread_id, send: d.send === true })) });
}
