import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";
import { db, DEALS_INBOX, link, nameOf, when } from "@/lib/db";
import { mailWhole, type FullMail } from "@/lib/google";

/** The email itself, whole, as it came: from the desk's copy if Gmail can't be reached. */
export default async function MailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = (await params).id.replace(/[^\w-]/g, "");
  const { data: rows } = await db().from("mail").select("gmail_id, business_id, thread_id, sender, recipients, subject, body, sent_at, attachments")
    .eq("gmail_id", id).limit(5);
  if (!rows?.length) notFound();
  const first = rows[0];
  const { data: deals } = await db().from("tracking").select("business_id, display_name, businesses(name)").in("business_id", rows.map((r) => r.business_id));
  let whole: FullMail | null = null;
  let problem = "";
  try { whole = await mailWhole(id); } catch (e) { problem = e instanceof Error ? e.message : String(e); }
  const thread = whole?.threadId ?? first.thread_id;
  const gmail = `https://mail.google.com/mail/?authuser=${encodeURIComponent(DEALS_INBOX)}#all/${encodeURIComponent(thread ?? id)}`;
  const files = whole?.files ?? first.attachments ?? [];
  // An email filed on one business: Maia knows that's the one he's reading about.
  const only = deals?.length === 1 ? { id: deals[0].business_id, name: nameOf((deals[0] as unknown as { businesses: { name: string } }).businesses, deals[0]) } : undefined;
  return (
    <Shell user={user} active="/pipeline" about={only}>
      <p className="lsub">{(deals ?? []).map((d, i) => (
        <span key={d.business_id}>{i ? " " : ""}<Link className="bp-back" href={link(d.business_id)}>{nameOf((d as unknown as { businesses: { name: string } }).businesses, d)}</Link></span>
      ))}</p>
      <h1>{whole?.subject || first.subject || "(no subject)"}</h1>
      <section className="card mailwhole">
        <dl className="mailhead">
          <dt>From</dt><dd>{whole?.from || first.sender}</dd>
          <dt>To</dt><dd>{whole?.to || first.recipients || "Tom"}</dd>
          {whole?.cc ? <><dt>Cc</dt><dd>{whole.cc}</dd></> : null}
          <dt>When</dt><dd>{when(first.sent_at)}</dd>
          {files.length ? <><dt>Files</dt><dd>{files.join(", ")}</dd></> : null}
        </dl>
        <a className="btn primary" href={gmail} target="_blank" rel="noreferrer">Open in Gmail</a>
        {problem ? <p className="note warn">Gmail couldn&apos;t be read just now ({problem}), so this is the desk&apos;s copy.</p> : null}
        <div className="writing mailtext">{whole?.text || first.body}</div>
      </section>
    </Shell>
  );
}
