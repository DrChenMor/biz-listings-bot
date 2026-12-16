import Link from "next/link";
import { StageSelect } from "@/components/stage-select";
import { StatusNote } from "@/components/status-note";
import { setStage } from "@/lib/actions";
import { link, nameOf, PASSED, STAGES } from "@/lib/db";

/** The fields the quick view needs. Pipeline passes whole rows; Today asks the database for just these. */
export type QuickRow = {
  business_id: string; stage: string; display_name?: string | null; product?: string | null; location?: string | null;
  status_note?: string | null; status_note_at?: string | null; status_note_by?: string | null;
  approached_on: string | null; followed_up_on: string | null;
  businesses: { id?: string; name: string; suburb?: string | null; category?: string | null; types?: string[] | null; status?: string | null };
};

/** One colour per stage, so a stage reads at a glance in the list and on Today. */
const TONES: Record<string, string> = {
  Shortlist: "#8a84a3", Approached: "#6c47ff", "NDA signed": "#c026d3", "Documents in": "#2f7bea", "First meet": "#0fa58a",
  "Deal analysis": "#e67a22", "Deal bundle": "#e0407a", "Pitch / offer": "#c99700", "Term sheet": "#0891b2", "Due diligence": "#3459d4",
  "Deal re-work": "#a0522d", "Deal closed": "#17863f", Completion: "#0d5f30", [PASSED]: "#9a94ad", Archived: "#9a94ad",
};
export const tone = (stage: string) => TONES[stage] ?? "#6c47ff";

/** Days since Tom last did something on the deal: the approach, the last follow-up, or his latest status note. */
export const sinceContact = (r: { approached_on: string | null; followed_up_on: string | null; status_note_at?: string | null }) => {
  const last = [r.approached_on, r.followed_up_on, r.status_note_at?.slice(0, 10)].filter(Boolean).sort().pop();
  return last ? Math.round((Date.now() - Date.parse(last)) / 864e5) : null;
};

function Days({ days }: { days: number | null }) {
  if (days === null) return <span className="qdays none">No contact yet</span>;
  const heat = days < 5 ? "fresh" : days < 12 ? "warm" : "cold";
  return <span className={`qdays ${heat}`} title="Days since the approach, the last follow-up or the latest note">{days === 0 ? "Today" : `${days}d ago`}</span>;
}

/**
 * Tom's quick view: one line per business (name and product, stage, status note, days since the last contact,
 * Follow up), grouped by stage. The stage menu moves a business straight away; the note is edited in place.
 */
export function QuickList({ rows, here, groups, follow, waiting, label = "Businesses" }: {
  rows: QuickRow[]; here: string; groups: string[] | null; follow?: (r: QuickRow) => string | null;
  /** How many things wait for Tom on each business (the Actions box), by business id. */
  waiting?: Map<string, number>; label?: string;
}) {
  return (
    <div className="qlist" role="table" aria-label={label}>
      <div className="qhead" role="row">
        <span role="columnheader">Business</span><span role="columnheader">Stage</span><span role="columnheader">Status</span>
        <span role="columnheader">Last contact</span><span role="columnheader"><span className="sr">Actions</span></span>
      </div>
      {(groups ?? [""]).map((group) => {
        // No groups: one list in the order given (Today shows the latest first).
        const inGroup = groups ? rows.filter((r) => group === "Archived" || r.stage === group) : rows;
        if (!inGroup.length) return null;
        return (
          <div key={group} role="rowgroup" style={{ ["--tone" as string]: tone(group) }}>
            {groups ? <div className="qgroup" role="row"><span role="columnheader"><i className="qdot" aria-hidden="true" />{group}<span className="qcount">{inGroup.length}</span></span></div> : null}
            {inGroup.map((r) => {
              const b = r.businesses;
              const id = b.id ?? r.business_id;
              const name = nameOf(b, r);
              const what = [r.product || b.category || b.types?.[0], r.location || b.suburb].filter(Boolean).join(" · ");
              const followLink = follow ? follow(r) : null;
              return (
                <div className="qrow" role="row" key={r.business_id} style={{ ["--tone" as string]: tone(r.stage) }}>
                  <span className="qname" role="cell">
                    <span className="qmark" aria-hidden="true">{name.trim().slice(0, 1).toUpperCase()}</span>
                    <span className="qtext">
                      <Link href={link(id)} className="ltitle" title={name !== b.name ? `Listed as: ${b.name}` : name}>{name}</Link>
                      {waiting?.get(id) ? <Link href={`${link(id)}#actions`} className="waitcount" title="Waiting for Tom: open the Actions box">{waiting.get(id)} waiting</Link> : null}
                      <span className="lsub dclip">{what || "—"}{b.status === "Removed" ? " · listing ended" : ""}</span>
                    </span>
                  </span>
                  <span className="qstage" role="cell">
                    <form action={setStage}>
                      <StageSelect stages={[...STAGES, PASSED]} current={r.stage} label={`Stage for ${name}`}>
                        <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={here} />
                      </StageSelect>
                    </form>
                  </span>
                  <span className="qnote" role="cell"><StatusNote id={id} note={r.status_note ?? null} at={r.status_note_at ?? null} by={r.status_note_by ?? null} compact /></span>
                  <span className="qlast" role="cell"><Days days={sinceContact(r)} /></span>
                  <span className="qact" role="cell">{followLink ? <a href={followLink} target="_blank" rel="noreferrer" className="qbtn">Follow up</a>
                    : follow && r.stage !== "Shortlist" && r.stage !== PASSED ? <Link href={`${link(id)}#contacts`} className="qbtn warn" title="No contact yet: emails about it can't be copied">Add contact</Link> : null}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/** Stage tiles: how many businesses sit at each stage, each a link to that stage alone. */
export function StageTiles({ rows }: { rows: { stage: string }[] }) {
  const counts = STAGES.map((stage) => ({ stage, n: rows.filter((r) => r.stage === stage).length })).filter((s) => s.n);
  if (!counts.length) return null;
  return (
    <div className="stiles">
      {counts.map(({ stage, n }) => (
        <Link key={stage} href={`/pipeline?stage=${encodeURIComponent(stage)}`} className="stile" style={{ ["--tone" as string]: tone(stage) }}>
          <span className="stilenum">{n}</span><span className="stilelab">{stage}</span>
        </Link>
      ))}
    </div>
  );
}
