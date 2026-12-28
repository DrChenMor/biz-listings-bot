import Link from "next/link";
import { dial, phones } from "@/lib/phone";
import { addContact, linkUnmatched, removeContact } from "@/lib/actions";
import { suggestBusinesses } from "@/lib/suggest";
import { db, when } from "@/lib/db";
import { followUpLink } from "@/lib/mail";
import { Feedback } from "@/components/feedback";

type Mail = { gmail_id: string; sent_at: string; sender: string | null; recipients: string | null; subject: string | null; body: string | null; incoming: boolean; attachments: string[] };

const shortName = (header: string | null) => (header ?? "").replace(/<[^>]*>/g, "").replace(/"/g, "").trim() || header || "";

/** The people we email about this business. The email copier copies their emails here. */
export async function ContactsCard({ id, name, listed }: { id: string; name: string; listed: string }) {
  const { data } = await db().from("contacts").select("id, email, name, role, phone").eq("business_id", id).order("added_at");
  const { data: last } = await db().from("mail").select("thread_id").eq("business_id", id).not("thread_id", "is", null)
    .order("sent_at", { ascending: false }).limit(1).maybeSingle();
  const follow = followUpLink(name, data ?? [], last?.thread_id ?? null);
  // Unfiled emails that seem to be about this business: one click makes the sender a contact.
  const { data: unfiled } = await db().from("unmatched_mail").select("gmail_id, sender, sender_name, subject, snippet, sent_at")
    .eq("dismissed", false).order("sent_at", { ascending: false }).limit(200);
  const likely = (unfiled ?? []).filter((m) => suggestBusinesses(m, [{ id, name: listed, display_name: name }]).length).slice(0, 5);
  return (
    <section className="card" id="contacts"><h2>Contacts</h2>
      {!(data ?? []).length ? <p className="note warn">No contact yet, so emails about this business aren&apos;t copied here. Add the seller&apos;s or broker&apos;s email or phone below.</p> : null}
      {likely.length ? (
        <div className="note">
          <b>Emails that look like they&apos;re about this business:</b>
          {likely.map((m) => (
            <form action={linkUnmatched} className="contactrow" key={m.gmail_id}>
              <input type="hidden" name="gmail_id" value={m.gmail_id} /><input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={`/b/${encodeURIComponent(id)}#contacts`} />
              <span><span className="ltitle">{m.sender_name || m.sender}</span><span className="lsub"> {m.subject} · {when(m.sent_at)}</span></span>
              <button type="submit" className="btn">Add as contact</button>
            </form>
          ))}
        </div>
      ) : null}
      <p className="lsub">The seller's and broker's email addresses. Emails to and from them are copied here and into the Communication doc in Drive each day.</p>
      {follow ? <p><a className="btn" href={follow} target="_blank" rel="noreferrer">{last?.thread_id ? "Follow up in the last email thread" : "Write a follow-up email"}</a>
        <span className="lsub"> Opens Tom&apos;s deals Gmail. Nothing is sent until you press Send.</span></p> : null}
      {(data ?? []).map((c) => (
        <form action={removeContact} className="item contactrow" key={c.id}>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="contact" value={c.id} />
          <span><span className="ltitle">{c.name || c.email || c.phone}</span>
            <span className="lsub">{[c.role, c.email].filter(Boolean).join(" · ")}{phones(c.phone).map((n) => <span key={n}> · <a href={`tel:${dial(n)}`}>{n}</a></span>)}{c.phone && !phones(c.phone).length ? <> · {c.phone}</> : null}</span></span>
          <button type="submit" className="plain danger" aria-label={`Remove ${c.name || c.email || c.phone}`}>Remove</button>
        </form>
      ))}
      <form action={addContact} className="actions folderrow" style={{ marginTop: 8 }}>
        <input type="hidden" name="id" value={id} />
        <input className="input" name="name" placeholder="Name" aria-label="Name" style={{ flex: "1 1 140px" }} />
        <input className="input" name="email" type="email" placeholder="Email (optional)" aria-label="Email address" style={{ flex: "2 1 180px" }} />
        <input className="input" name="phone" type="tel" placeholder="Phone (optional)" aria-label="Phone" style={{ flex: "1 1 130px" }} />
        <select name="role" aria-label="Role" defaultValue="Seller"><option>Seller</option><option>Broker</option><option>Other</option></select>
        <button type="submit" className="btn primary">Add</button>
      </form>
    </section>
  );
}

/** Every email copied for this business, newest first, without the quoted earlier replies. */
export async function CommunicationCard({ id }: { id: string }) {
  const { data } = await db().from("mail").select("*").eq("business_id", id).order("sent_at", { ascending: false }).limit(50);
  const mail = (data ?? []) as Mail[];
  if (!mail.length) return null;
  return (
    <section className="card"><h2>Communication</h2>
      {mail.map((m) => (
        <details className="mail" key={m.gmail_id}>
          <summary>
            <span className="ltitle">{m.incoming ? shortName(m.sender) : `Tom to ${shortName(m.recipients)}`}{m.subject ? `: ${m.subject}` : ""}</span>
            <span className="lsub">{when(m.sent_at)}{m.attachments?.length ? ` · ${m.attachments.length} attachment${m.attachments.length > 1 ? "s" : ""}` : ""}</span>
          </summary>
          <div className="writing">{m.body}</div>
          <p><Link className="qbtn" href={`/mail/${m.gmail_id}`}>Open the whole email</Link></p>
          {m.attachments?.length ? <p className="lsub">Attached: {m.attachments.join(", ")}. Saved in the Drive folder.</p> : null}
          <Feedback business={id} agent="Mail sorter" item={`Filed on this deal: ${m.subject ?? "an email"} (${m.gmail_id})`}
            about="filing this email here" label="Filed on the right deal" hint="What's off? e.g. it's another deal" />
        </details>
      ))}
    </section>
  );
}
