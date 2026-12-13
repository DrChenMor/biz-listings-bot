import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { keyIsRight } from "@/lib/mail";

export const dynamic = "force-dynamic";

/** The Apps Script reports each broker link: saved into the deal's folder, left (a web page), or what went wrong. */
export async function POST(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return NextResponse.json({ error: "Wrong key" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { id?: number; status?: string; file_id?: string; file_name?: string; error?: string };
  const status = ["saved", "skipped", "failed"].includes(String(body.status)) ? String(body.status) : "failed";
  const { data: row } = await db().from("link_saves").select("id, business_id, label").eq("id", Number(body.id)).maybeSingle();
  if (!row) return NextResponse.json({ error: "No such link" }, { status: 404 });
  const { error } = await db().from("link_saves").update({
    status, file_id: body.file_id ?? null, file_name: body.file_name ?? null, error: body.error ? String(body.error).slice(0, 300) : null, done_at: new Date().toISOString(),
  }).eq("id", row.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const text = status === "saved" ? `Saved ${body.file_name ?? row.label ?? "the broker's file"} from the broker's link into the Drive folder`
    : `Couldn't save the broker's link (${row.label ?? "a file"}) into Drive: ${body.error ?? "unknown"}. Open it from the email.`;
  await db().from("activity").insert({ business_id: row.business_id, who: "Email copier", text: text.slice(0, 300) });
  return NextResponse.json({ ok: true });
}
