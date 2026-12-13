import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureFolder } from "@/lib/deal-folder";
import { logEvent } from "@/lib/log";
import { keyIsRight } from "@/lib/mail";

export const dynamic = "force-dynamic";

/** Files brokers sent as links, for the Apps Script to save into each deal's Drive folder (every 5 minutes). */
export async function GET(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return NextResponse.json({ error: "Wrong key" }, { status: 401 });
  const { data, error } = await db().from("link_saves").select("id, business_id, url, label").eq("status", "queued").order("made_at").limit(10);
  if (error) {
    await logEvent("error", "The broker links list couldn't be read", error.message, null, "/api/links");
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  // A deal with no folder yet gets one now, made by the agent, so the file always has somewhere to go.
  const ids = [...new Set((data ?? []).map((l) => l.business_id))];
  const folder = new Map(await Promise.all(ids.map(async (id) => [id, await ensureFolder(id)] as const)));
  return NextResponse.json({ links: (data ?? []).map((l) => ({ id: l.id, url: l.url, label: l.label, folder_id: folder.get(l.business_id) ?? null })) });
}
