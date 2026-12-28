import { Shell } from "@/components/shell";
import { TemplateCard } from "@/components/template-card";
import { resetTemplate, saveBuyerDetails, saveSettings, saveTemplate } from "@/lib/actions";
import { BUYER_FIELDS, buyerDetails } from "@/lib/buyer-fields";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { settings, templates } from "@/lib/drafts";
import { draftStats } from "@/lib/outcomes";
import { VARIABLES } from "@/lib/templates";

export const dynamic = "force-dynamic";

const SAVED: Record<string, string> = {
  settings: "Settings saved.", buyer: "Tom's details for broker forms saved.", badlink: "The booking link must start with https://.", empty: "A template needs a subject and some words.",
};

/** The emails the deal buttons draft, for Tom to put in his own words, with how each one is doing. */
export default async function Templates({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const query = await searchParams;
  const [all, set, { data: rows }] = await Promise.all([
    templates(), settings(), db().from("drafts").select("template, status, outcome, similarity, in_gmail_at, replied_at"),
  ]);
  const buyer = buyerDetails(set.agent_buyer);
  const stats = Object.fromEntries(draftStats(rows ?? [], new Date().toISOString()).map((s) => [s.template, s]));
  const message = query.unknown ? `Not saved: "${query.unknown.split(",").join('", "').replace(/_/g, " ")}" isn't a name the desk knows. Use the name buttons under the email instead.`
    : query.saved ? SAVED[query.saved] ?? "Saved." : null;

  return (
    <Shell user={user} active="/templates">
      <h1>Templates</h1>
      <p className="lede">The emails the deal buttons draft in Tom&apos;s Gmail. Change the words here; every new draft uses them. Nothing is sent until Tom presses Send in Gmail.</p>
      {message ? <p className={query.unknown || query.saved === "badlink" || query.saved === "empty" ? "note warn" : "note"} role="status">{message}</p> : null}
      <div className="twocol">
        <div className="stack">
          <p className="lsub">Tap a template to open it. Names like First name fill themselves in for each deal.</p>
          {Object.entries(all).map(([key, t]) => {
            const s = stats[key];
            return (
              <TemplateCard key={key} id={key} name={t.name} when={t.when} subject={t.subject} body={t.body} edited={Boolean(t.edited)}
                startOpen={query.saved === key || Boolean(query.unknown && query.key === key)}
                stats={s ? `drafted ${s.made}×, ${s.as_is} sent as is, ${s.replied} replied` : null}
                save={saveTemplate} reset={resetTemplate} />
            );
          })}
        </div>
        <div className="stack">
          <section className="card" id="settings"><h2>Settings</h2>
            <form action={saveSettings} className="stack">
              <label className="field">Booking link (Google Calendar booking page)<input className="input" name="booking_link" type="url" placeholder="https://calendar.app.google/..." defaultValue={set.booking_link ?? ""} /></label>
              <label className="field">Sign the emails as<input className="input" name="my_name" defaultValue={set.my_name ?? "Tom"} /></label>
              <span className="actions"><button type="submit" className="btn primary">Save settings</button></span>
            </form>
            <p className="lsub">To make the booking link: in Google Calendar, Create, then Appointment schedule. Copy its booking page link here.</p>
          </section>
          <section className="card" id="buyer"><h2>Tom&apos;s details for broker forms</h2>
            <p className="lsub">When Tom presses &quot;Let the agent sign it&quot;, the agent fills a broker&apos;s confidentiality form with these. It never makes up an answer: a question these don&apos;t answer stops it, and it says which.</p>
            <form action={saveBuyerDetails} className="stack">
              {BUYER_FIELDS.map(([key, label]) => (
                <label className="field" key={key}>{label}<input className="input" name={key} defaultValue={buyer[key] ?? ""} /></label>
              ))}
              <span className="actions"><button type="submit" className="btn primary">Save details</button></span>
            </form>
          </section>
          <section className="card"><h2>Names you can use</h2>
            <p className="lsub">Tap a name under the email to add it. Typing works too, any way you like: {"{first name}"}, {"{{First Name}}"} or {"{name}"} all mean First name. Put [ ] around anything you&apos;ll write yourself, like [day and time]; the draft reminds you.</p>
            {VARIABLES.map((v) => (
              <div className="fact" key={v.key}><span className="flab"><span className="ph">{v.label}</span></span><span className="fval">{v.means}</span></div>
            ))}
          </section>
        </div>
      </div>
    </Shell>
  );
}
