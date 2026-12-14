import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startWorkflow } from "@/lib/github";
import { logEvent } from "@/lib/log";
import { IncomingMail, keyIsRight, saveMail } from "@/lib/mail";

export const dynamic = "force-dynamic";

const denied = () => NextResponse.json({ error: "Wrong key" }, { status: 401 });

/** The addresses the email copier should look for: every contact of a business in the pipeline. */
export async function GET(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return denied();
  const { data, error } = await db().from("contacts").select("email").not("email", "is", null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ contacts: [...new Set((data ?? []).map((c) => c.email))], lookbackDays: 120, unmatchedDays: 14 });
}

/** A batch of emails from Tom's inbox. Answers where each new one should be copied. */
export async function POST(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return denied();
  const body = (await request.json().catch(() => null)) as { messages?: IncomingMail[] } | null;
  const messages = (body?.messages ?? []).slice(0, 100).map((m) => ({
    ...m, subject: String(m.subject ?? "").slice(0, 500), body: String(m.body ?? "").slice(0, 50_000),
    attachments: (m.attachments ?? []).map((a) => String(a).slice(0, 200)).slice(0, 30),
  }));
  try {
    const results = await saveMail(messages);
    // New email on a deal wakes the agents now: GitHub's own 30-minute timer often runs only a few times a day. GitHub
    // keeps one run going and one waiting, so a busy inbox doesn't start a run per email.
    if (results.some((r) => r.targets.length)) {
      const woke = await startWorkflow("agent-replies.yml");
      if (woke.problem) await logEvent("problem", "Couldn't wake the agents for new email", woke.problem, "Email copier", "/api/mail");
    }
    return NextResponse.json({ results });
  } catch (e) {
    await logEvent("email", "The email copier's batch couldn't be saved", e instanceof Error ? e.message : String(e));
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save" }, { status: 500 });
  }
}
