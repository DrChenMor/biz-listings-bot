import { Shell } from "@/components/shell";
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
  const message = query.unknown ? `Not saved: {{${query.unknown.split(",").join("}}, {{")}}} isn't one of the names below. Check the spelling.`
    : query.saved ? SAVED[query.saved] ?? "Saved." : null;

  return (
    <Shell user={user} active="/templates">
      <h1>Templates</h1>
      <p className="lede">The emails the deal buttons draft in Tom&apos;s Gmail. Change the words here; every new draft uses them. Nothing is sent until Tom presses Send in Gmail.</p>
      {message ? <p className={query.unknown || query.saved === "badlink" || query.saved === "empty" ? "note warn" : "note"} role="status">{message}</p> : null}
      <div className="twocol">
        <div className="stack">
          {Object.entries(all).map(([key, t]) => {
            const s = stats[key];
            return (
              <section className="card" id={key} key={key}>
                <h2>{t.name}</h2>
                <p className="lsub">{t.when}.{t.edited ? " Tom's wording." : " The starting version."}</p>
                {s ? <p className="lsub">Drafted {s.made} times: {s.as_is} sent as it was, {s.edited} edited{s.kept != null ? ` (${Math.round(s.kept * 100)}% kept on average)` : ""}, {s.not_sent} not sent, {s.replied} replied to.</p> : null}
                <form action={saveTemplate} className="stack">
                  <input type="hidden" name="key" value={key} />
                  <label className="field">Subject (used for a new email; a reply keeps the thread&apos;s subject)<input className="input" name="subject" defaultValue={t.subject} required /></label>
                  <label className="field">Email<textarea className="input" name="body" defaultValue={t.body} rows={Math.min(18, t.body.split("\n").length + 2)} required /></label>
                  <span className="actions"><button type="submit" className="btn primary">Save</button></span>
                </form>
                {t.edited ? (
                  <form action={resetTemplate}><input type="hidden" name="key" value={key} /><button type="submit" className="plain">Back to the starting version</button></form>
                ) : null}
              </section>
            );
          })}
        </div>
        <div className="stack">
          <section className="card" id="settings"><h2>Settings</h2>
            <form action={saveSettings} className="stack">
              <label className="field">Booking link (Google Calendar booking page)<input className="input" name="booking_link" type="url" placeholder="https://calendar.app.google/..." defaultValue={set.booking_link ?? ""} /></label>
              <label className="field">Sign the emails as<input className="input" name="my_name" defaultValue={set.my_name ?? "Tom"} /></label>
              <span className="actions"><button type="submit" className="btn">Save settings</button></span>
            </form>
            <p className="lsub">To make the booking link: in Google Calendar, Create, then Appointment schedule. Copy its booking page link here.</p>
          </section>
          <section className="card" id="buyer"><h2>Tom&apos;s details for broker forms</h2>
            <p className="lsub">When Tom presses &quot;Let the agent sign it&quot;, the agent fills a broker&apos;s confidentiality form with these. It never makes up an answer: a question these don&apos;t answer stops it, and it says which.</p>
            <form action={saveBuyerDetails} className="stack">
              {BUYER_FIELDS.map(([key, label]) => (
                <label className="field" key={key}>{label}<input className="input" name={key} defaultValue={buyer[key] ?? ""} /></label>
              ))}
              <span className="actions"><button type="submit" className="btn">Save details</button></span>
            </form>
          </section>
          <section className="card"><h2>Names you can use</h2>
            <p className="lsub">Write them with two curly brackets, like {"{{first_name}}"}. Write [ ] around anything Tom must fill in himself; the draft reminds him.</p>
            {VARIABLES.map((v) => (
              <div className="fact" key={v.key}><span className="flab">{`{{${v.key}}}`}</span><span className="fval">{v.means}</span></div>
            ))}
          </section>
        </div>
      </div>
    </Shell>
  );
}
