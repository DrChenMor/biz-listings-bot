import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { keyIsRight } from "@/lib/mail";

export const dynamic = "force-dynamic";

/**
 * The email copier sends the Gmail ids it found; this answers which ones the Deal desk already saved, so the copier
 * reads only new email and stays inside Gmail's per-minute limit. An email already copied to one business isn't read
 * again if its sender later becomes a contact of a second business too: that rare case is left out on purpose.
 */
export async function POST(request: Request) {
  if (!keyIsRight(request.headers.get("x-deal-desk-key"))) return NextResponse.json({ error: "Wrong key" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { ids?: unknown[] } | null;
  const ids = [...new Set((Array.isArray(body?.ids) ? body.ids : []).map(String).filter((id) => /^[0-9a-f]{6,32}$/i.test(id)))].slice(0, 1000);
  const known = new Set<string>();
  // A few hundred ids at a time keeps each database request short.
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db().from("mail").select("gmail_id").in("gmail_id", ids.slice(i, i + 200));
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    for (const row of data ?? []) known.add(row.gmail_id);
  }
  return NextResponse.json({ known: [...known] });
}
