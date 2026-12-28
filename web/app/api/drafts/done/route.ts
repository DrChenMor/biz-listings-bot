import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { keyIsRight } from "@/lib/mail";
import { DEFAULT_TEMPLATES } from "@/lib/templates";

export const dynamic = "force-dynamic";

/** The Apps Script reports each draft: in Gmail (with its ids), or what Gmail said when it refused. */
export async function POST(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return NextResponse.json({ error: "Wrong key" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as {
    id?: number; draft_id?: string; message_id?: string; thread_id?: string; error?: string; sent?: boolean;
  };
  const { data: draft } = await db().from("drafts").select("id, business_id, template, subject, thread_id").eq("id", Number(body.id)).maybeSingle();
  if (!draft) return NextResponse.json({ error: "No such draft" }, { status: 404 });
  const name = DEFAULT_TEMPLATES[draft.template]?.name ?? draft.template;
  if (body.sent) {
    // A reply Tom said yes to on the desk: Gmail sent it.
    const { error } = await db().from("drafts").update({ status: "sent", sent_at: new Date().toISOString(), outcome: "as_is", similarity: 1,
      gmail_message_id: body.message_id ?? null, thread_id: draft.thread_id ?? body.thread_id ?? null }).eq("id", draft.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await db().from("activity").insert({ business_id: draft.business_id, who: "Email copier", text: `${draft.template === "nda_done" ? "Told the broker the form is signed" : "Sent the reply Tom approved"}: ${draft.subject}`.slice(0, 300) });
    return NextResponse.json({ ok: true });
  }
  const change = body.error
    ? { status: "failed", error: String(body.error).slice(0, 500) }
    : { status: "in_gmail", error: null, in_gmail_at: new Date().toISOString(), gmail_draft_id: body.draft_id ?? null,
      gmail_message_id: body.message_id ?? null, thread_id: draft.thread_id ?? body.thread_id ?? null };
  const { error } = await db().from("drafts").update(change).eq("id", draft.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await db().from("activity").insert({
    business_id: draft.business_id, who: "Email copier",
    text: body.error ? `Gmail refused the ${name} draft: ${String(body.error).slice(0, 200)}` : `${name} draft is ready in Gmail: ${draft.subject}`.slice(0, 300),
  });
  if (body.error) await logEvent("problem", `Gmail refused the ${name} draft`, String(body.error), null, `/b/${draft.business_id}`);
  return NextResponse.json({ ok: true });
}
