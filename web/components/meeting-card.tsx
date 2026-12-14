import Link from "next/link";
import { db, link } from "@/lib/db";
import { applyDebrief, saveMeetingNotes } from "@/lib/meeting-actions";
import { STAGES } from "@/lib/stages";
import { SHEETS } from "@/lib/worksheets";

type Debrief = {
  how_it_went?: string; learned?: { fact: string; source: string }[]; pros?: string[]; cons?: string[]; risks?: string[];
  still_missing?: string[]; next_questions?: string[]; analysis?: Record<string, { value: string; source: string }>; deal_notes?: string;
};

const LABELS = Object.fromEntries(SHEETS.analysis.sections.flatMap((s) => s.fields).map((f) => [f.key, f]));
const money = (v: string) => { const n = Number(String(v).replace(/[^0-9.]/g, "")); return n ? `$${Math.round(n).toLocaleString("en-AU")}` : v; };
const when = (at: string) => new Date(at).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Perth" });

function List({ title, items, tone }: { title: string; items?: string[]; tone: string }) {
  return items?.length ? (
    <div className={`mt-list mt-${tone}`}>
      <b>{title}</b>
      <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  ) : null;
}

/**
 * After the meeting: Tom's notes go in here (or a transcript in the Drive folder), the after-meeting agent writes the
 * debrief, and Tom puts its figures into the Deal Analysis with one button. Shown from First meet, or once a meeting is set.
 */
export async function MeetingCard({ id, stage, meetingOn }: { id: string; stage: string | null; meetingOn: string | null }) {
  const [{ data: notes }, { data: d }] = await Promise.all([
    db().from("meeting_notes").select("id, notes, met_on, added_by, added_at").eq("business_id", id).order("added_at", { ascending: false }),
    db().from("debriefs").select("summary, made_at, applied_at, applied_by").eq("business_id", id).maybeSingle(),
  ]);
  const past = STAGES.indexOf(stage ?? "") >= STAGES.indexOf("First meet");
  if (!past && !meetingOn && !notes?.length) return null;
  const debrief = (d?.summary ?? null) as Debrief | null;
  const waiting = notes?.length && (!d || notes[0].added_at > d.made_at);
  const rows = Object.entries(debrief?.analysis ?? {}).filter(([key]) => key !== "ask_multiple");

  return (
    <section className="card meeting" id="meeting">
      <h2>After the meeting</h2>
      {waiting ? <p className="note mt-wait"><span className="mt-dot" aria-hidden="true" /> The after-meeting agent is reading your notes. The debrief shows here in a few minutes.</p> : null}
      {debrief ? (
        <div className="mt-debrief">
          <p className="mt-how">{debrief.how_it_went}</p>
          {debrief.learned?.length ? (
            <div className="mt-list"><b>What the meeting showed</b>
              <ul>{debrief.learned.map((x, i) => <li key={i}>{x.fact} <span className="lsub">({x.source})</span></li>)}</ul>
            </div>
          ) : null}
          <div className="mt-grid">
            <List title="Good" items={debrief.pros} tone="good" />
            <List title="Not so good" items={debrief.cons} tone="bad" />
            <List title="Risks" items={debrief.risks} tone="risk" />
          </div>
          <List title="Still missing before an offer" items={debrief.still_missing} tone="plain" />
          <List title="Ask next" items={debrief.next_questions} tone="plain" />
          {rows.length ? (
            <div className="mt-fill">
              <b>For the Deal Analysis</b>
              <table className="mt-table"><tbody>
                {rows.map(([key, r]) => {
                  const f = LABELS[key];
                  return (
                    <tr key={key}>
                      <td>{f?.label ?? key}</td>
                      <td><b>{f?.type === "row" && f.money ? money(r.value) : r.value}</b>{r.source ? <span className="mt-src">{r.source}</span> : null}</td>
                    </tr>
                  );
                })}
              </tbody></table>
              {d?.applied_at ? <p className="lsub">Put into the <Link href={`${link(id)}/sheet/analysis`}>Deal Analysis</Link> by {d.applied_by} on {when(d.applied_at)}.</p> : (
                <form action={applyDebrief} className="mt-apply">
                  <input type="hidden" name="id" value={id} />
                  <button type="submit" className="btn primary">Put these in the Deal Analysis</button>
                  <span className="lsub">Only empty boxes are filled, each with where it came from. Check them on the <Link href={`${link(id)}/sheet/analysis`}>worksheet</Link>.</span>
                </form>
              )}
            </div>
          ) : null}
        </div>
      ) : !waiting ? <p className="lsub">Add your notes or paste the transcript. The after-meeting agent writes the debrief, fills what it can of the Deal Analysis for you to check, and the analyst asks your next step: build the bundle, ask for more, or pass.</p> : null}

      <details className="mt-add" open={!notes?.length}>
        <summary className="btn ghost">{notes?.length ? "Add more notes" : "Add your notes"}</summary>
        <form action={saveMeetingNotes}>
          <input type="hidden" name="id" value={id} />
          <label className="lsub">Met on <input className="input mt-date" type="date" name="met_on" defaultValue={meetingOn?.slice(0, 10) ?? ""} /></label>
          <textarea className="input" name="notes" rows={7} required
            placeholder={"What the owner said, the numbers they gave, how they run it, why they're selling, what worried you...\nOr paste the meeting transcript."} aria-label="Meeting notes" />
          <button type="submit" className="btn primary">Save, and write the debrief</button>
          <span className="lsub">Or put the transcript in the deal&apos;s Drive folder with &quot;meeting&quot; or &quot;transcript&quot; in its name.</span>
        </form>
      </details>
      {notes?.length ? (
        <details className="mt-old">
          <summary className="lsub">Your notes ({notes.length})</summary>
          {notes.map((n) => <div key={n.id} className="mt-note"><span className="lsub">{n.added_by} · {n.met_on ?? when(n.added_at)}</span><p>{n.notes}</p></div>)}
        </details>
      ) : null}
    </section>
  );
}
