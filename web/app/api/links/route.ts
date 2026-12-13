import { NextResponse } from "next/server";
import { db } from "@/lib/db";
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
  const ids = [...new Set((data ?? []).map((l) => l.business_id))];
  const { data: folders } = ids.length ? await db().from("tracking").select("business_id, drive_folder_id").in("business_id", ids) : { data: [] };
  const folder = new Map((folders ?? []).map((t) => [t.business_id, t.drive_folder_id as string | null]));
  return NextResponse.json({ links: (data ?? []).map((l) => ({ id: l.id, url: l.url, label: l.label, folder_id: folder.get(l.business_id) ?? null })) });
}
