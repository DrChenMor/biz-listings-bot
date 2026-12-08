import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logEvent } from "@/lib/log";
import { keyIsRight } from "@/lib/mail";

export const dynamic = "force-dynamic";

/** The email copier reports each run, so Today and Sources show when it last ran and how it went. */
export async function POST(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return NextResponse.json({ error: "Wrong key" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { copied?: number; unmatched?: number; skipped?: number; left?: number; error?: string; full?: boolean };
  const started = new Date().toLocaleString("sv-SE", { timeZone: "Australia/Perth" }).slice(0, 16);
  const skipped = Number(body.skipped) ? `, ${Number(body.skipped)} skipped` : "";
  const left = Number(body.left) ? `, ${Number(body.left)} left for the next run` : "";
  const result = body.error ? `error: ${String(body.error).slice(0, 200)}`
    : `ok, ${Number(body.copied) || 0} copied, ${Number(body.unmatched) || 0} not matched${skipped}${left}`;
  const { error } = await db().from("site_runs").upsert({ site: "email copier", started, result }, { onConflict: "site" });
  // The copier runs hourly now: a quiet hourly run isn't worth a line in the Log.
  if (body.error || body.full || Number(body.copied) || Number(body.unmatched)) {
    await logEvent("email", body.error ? "Email copier run failed" : body.full ? "Email copier ran (daily sweep)" : "Email copier ran", result);
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
