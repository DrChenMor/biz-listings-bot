import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { readSoon } from "@/lib/deal-folder";
import { bookFromLink } from "@/lib/flipbook";
import { queueFlipbook } from "@/lib/flipbook-queue";
import { keyIsRight } from "@/lib/mail";

export const dynamic = "force-dynamic";

/** The Apps Script reports each broker link: saved into the deal's folder, left (a web page), or what went wrong. */
export async function POST(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return NextResponse.json({ error: "Wrong key" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { id?: number; status?: string; file_id?: string; file_name?: string; error?: string };
  const status = ["saved", "skipped", "failed"].includes(String(body.status)) ? String(body.status) : "failed";
  const { data: row } = await db().from("link_saves").select("id, business_id, label, url").eq("id", Number(body.id)).maybeSingle();
  if (!row) return NextResponse.json({ error: "No such link" }, { status: 404 });
  const { error } = await db().from("link_saves").update({
    status, file_id: body.file_id ?? null, file_name: body.file_name ?? null, error: body.error ? String(body.error).slice(0, 300) : null, done_at: new Date().toISOString(),
  }).eq("id", row.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const text = status === "saved" ? `Saved ${body.file_name ?? row.label ?? "the broker's file"} from the broker's link into the Drive folder`
    : `Couldn't save the broker's link (${row.label ?? "a file"}) into Drive: ${body.error ?? "unknown"}. Open it from the email.`;
  await db().from("activity").insert({ business_id: row.business_id, who: "Email copier", text: text.slice(0, 300) });
  if (status === "saved") {
    // The file is in the folder: the reader reads it now, then the analyst gives Tom his one task.
    await readSoon(row.business_id, "Agent");
  } else {
    // A FlipHTML5 book (Download turned off): the flipbook bot makes the PDF into the folder, and the reader reads it.
    if (bookFromLink(row.url)) {
      const made = await queueFlipbook(row.business_id, row.url, "Agent", true);
      if (["started", "queued", "already"].includes(made)) {
        await db().from("activity").insert({ business_id: row.business_id, who: "Agent",
          text: `${row.label ?? "The broker's file"} is a flipbook: I'm saving it as a PDF into the Drive folder, then I'll read it.`.slice(0, 300) });
        return NextResponse.json({ ok: true, flipbook: made });
      }
    }
    // Something stopped the agent: Tom hears why, with the link to download it himself.
    const why = status === "skipped" ? "the link opens a web page (it may need a sign-in), not a file" : String(body.error ?? "the download failed");
    await db().from("actions").upsert({
      business_id: row.business_id, key: `linkfail:${row.id}`, kind: "ask", proposed_by: "Agent", status: "open",
      title: `I couldn't download ${row.label ?? "the broker's file"}: please save it to the deal's folder`.slice(0, 200),
      detail: `Why: ${why}. Open the link, download the file and drop it on the deal page; I'll read it and review it for you.`.slice(0, 500),
      payload: { kind: "download", links: [{ url: row.url, purpose: "documents", label: row.label ?? "Open the link" }] },
    }, { onConflict: "business_id,key" });
  }
  return NextResponse.json({ ok: true });
}
