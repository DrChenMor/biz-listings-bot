import { cancelEnquiry, queueEnquiry } from "@/lib/actions";
import { AGENT_SITES, Business, db, Enquiry, statusClass, when } from "@/lib/db";

/** What the broker agent has done for this business, and the button that starts it. */
export async function AgentCard({ business }: { business: Business }) {
  const { data: row } = await db().from("enquiries").select("*").eq("business_id", business.id).maybeSingle();
  const enquiry = row as Enquiry | null;
  const can = business.kind === "sale" && AGENT_SITES.includes(business.site) && business.url && business.on_sheet && business.status !== "Sold";
  const { data: emails } = enquiry ? await db().from("agent_emails").select("*").eq("enquiry_id", enquiry.id).order("at") : { data: [] };
  const { data: files } = enquiry ? await db().from("agent_documents").select("*").eq("enquiry_id", enquiry.id).order("at") : { data: [] };

  return (
    <>
      <section className="card"><h2>Broker agent</h2>
        {enquiry ? (
          <p><span className={statusClass(enquiry.status)}>{enquiry.status}</span> <span className="lsub">{enquiry.detail}</span></p>
        ) : can ? <p className="lsub">Sends the first enquiry, reads the reply and returns a plain NDA.</p>
          : <p className="lsub">The agent can't approach this business.</p>}
        {can && (!enquiry || enquiry.status === "Test only") ? (
          <form action={queueEnquiry}><input type="hidden" name="id" value={business.id} /><button type="submit" className="btn primary">Send first enquiry</button></form>
        ) : null}
        {enquiry?.status === "Queued" ? (
          <form action={cancelEnquiry}><input type="hidden" name="id" value={business.id} /><button type="submit" className="btn">Take it back</button></form>
        ) : null}
        {emails?.map((email: any) => (
          <div className="log" key={email.id}>
            <span className="ldate">{when(email.at)} · {email.direction === "in" ? `From ${email.sender}` : `To ${email.recipient}`}</span>
            {email.summary ?? email.subject}
          </div>
        ))}
        {files?.length ? <h3>Files</h3> : null}
        {files?.map((file: any) => <div className="log" key={file.id}><a href={`/doc/${file.id}`} target="_blank" rel="noreferrer">{file.name}</a> <span className="lsub">{file.kind}</span></div>)}
      </section>
    </>
  );
}
