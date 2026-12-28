import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { ConfirmButton } from "@/components/confirm-button";
import { StageSelect } from "@/components/stage-select";
import { StatusNote } from "@/components/status-note";
import { QuickList, QuickRow, tone } from "@/components/quick-list";
import { STAGE_MEANING } from "@/lib/stage-look";
import { Info } from "@/components/info";
import { tomsFollowUps, waitingFor } from "@/lib/waiting-load";
import { SaveButton } from "@/components/save-button";
import { suggestBusinesses } from "@/lib/suggest";
import { OverviewInputs, OVERVIEW_ROWS, overviewValues } from "@/components/overview";
import { NameSuggestion, NameSuggestions } from "@/components/name-suggestions";
import { addBusiness, addFromFolder, archiveBusiness, binFolder, deleteBusiness, dismissUnmatched, followedUp, linkFolder, linkUnmatched, restoreBusiness, saveDealCard, setStage } from "@/lib/actions";
import { requireUser } from "@/lib/auth";
import { BY_HAND, Business, dealCard, db, link, money, nameOf, PASSED, STAGES, Tracking, when } from "@/lib/db";
import { businessFolders, driveReady, DriveFolder, folderLink } from "@/lib/drive";
import { followUpLink } from "@/lib/mail";

export const dynamic = "force-dynamic";

type Row = Tracking & { businesses: Business };

/** The views on the strip: one stage, or a group of them. Each is its own address, so it can be bookmarked. */
const VIEWS: Record<string, { label: string; shows: (r: Row) => boolean }> = {
  active: { label: "Active", shows: (r) => !r.archived_at && r.stage !== PASSED },
  all: { label: "All", shows: (r) => !r.archived_at },
  passed: { label: "Passed", shows: (r) => !r.archived_at && r.stage === PASSED },
  ended: { label: "Listing ended", shows: (r) => !r.archived_at && r.businesses.status === "Removed" },
  archive: { label: "Archive", shows: (r) => Boolean(r.archived_at) },
};

const stageLink = (stage: string, cards = false) => `/pipeline?stage=${encodeURIComponent(stage)}${cards ? "&layout=cards" : ""}`;

/** $710k, $3.6M: short enough for a card. */
function short(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (value >= 1_000) return `$${Math.round(value / 1_000)}k`;
  return money(value);
}

/** The small links at the bottom of a card. Delete asks first; archive is undone with Restore. */
function CardActions({ row, name, hidden, follow }: { row: Row; name: string; hidden: (more?: Record<string, string>) => React.ReactNode; follow?: string | null }) {
  const byHand = row.businesses.site === BY_HAND;
  const deleteQuestion = byHand
    ? `Delete ${name}? Its card, worksheets and notes are removed from the website. The Drive folder stays.`
    : `Delete ${name}? It leaves the pipeline with its card and worksheets, and is marked Not for us in Find. The Drive folder stays.`;
  return (
    <div className="dsmall">
      {!row.archived_at && row.drive_folder_id ? <a className="plain dark" href={folderLink(row.drive_folder_id)} target="_blank" rel="noreferrer">Drive</a> : null}
      {!row.archived_at && follow ? <a className="plain dark" href={follow} target="_blank" rel="noreferrer" title="Opens Tom's deals Gmail: the last email thread, or a new email to the contacts. You press Send.">Follow up</a>
        : !row.archived_at && row.stage !== "Shortlist" && row.stage !== PASSED ? <Link href={`${link(row.business_id)}#contacts`} className="plain nocontact">Add contact</Link> : null}
      {!row.archived_at && row.stage === "Approached"
        ? <form action={followedUp}>{hidden()}<button type="submit" className="plain dark">Followed up today</button></form> : null}
      {row.archived_at
        ? <form action={restoreBusiness}>{hidden()}<button type="submit" className="plain dark">Restore</button></form>
        : <form action={archiveBusiness}>{hidden({ move_folder: "yes" })}<button type="submit" className="plain dark" title="Takes it off every list and moves its Drive folder to Passed. Restore brings it back.">Archive</button></form>}
      <form action={deleteBusiness}>{hidden({ sure: "yes" })}<ConfirmButton question={deleteQuestion} className="plain danger">Delete</ConfirmButton></form>
    </div>
  );
}

function DealCard({ row, here, names, follow }: { row: Row; here: string; names: NameSuggestion[]; follow: string | null }) {
  const b = row.businesses;
  const card = dealCard(b, row);
  const name = nameOf(b, row);
  const hidden = (more: Record<string, string> = {}) => Object.entries({ id: b.id, back: here, ...more })
    .map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />);
  if (row.archived_at) {
    return (
      <article className="dcard">
        <Link href={link(b.id)} className="dname">{name}</Link>
        <span className="lsub">Was at {row.stage} · archived {when(row.archived_at)}{row.archived_by ? ` by ${row.archived_by}` : ""}</span>
        <CardActions row={row} name={name} hidden={hidden} />
      </article>
    );
  }
  const values = overviewValues(card, short);
  const dates = [row.approached_on ? `Approached ${when(row.approached_on)}` : "", row.followed_up_on ? `followed up ${when(row.followed_up_on)}` : ""]
    .filter(Boolean).join(" · ");
  return (
    <article className="dcard toned" style={{ ["--tone" as string]: tone(row.stage) }}>
      <span className="dstagetag">{row.stage}</span>
      <Link href={link(b.id)} className="dname" title={name !== b.name ? `Listed as: ${b.name}` : name}>{name}</Link>
      <StatusNote id={b.id} note={row.status_note ?? null} at={row.status_note_at ?? null} by={row.status_note_by ?? null} />
      <NameSuggestions suggestions={names} back={here} compact />
      {b.status === "Removed" ? <span className="pill r-stop">Listing ended</span> : null}
      {/* Tom's rows, always there: what's known, or a dash until someone fills it in. */}
      <dl className="drows">
        {OVERVIEW_ROWS.map(({ key, label }) => (
          <div key={key} className={key === "selling_reason" || key === "product" || key === "location" ? "drow wide" : "drow"}>
            <dt>{label}</dt>
            <dd className={values[key] ? "" : "unknown"} title={values[key] || undefined}>{values[key] || "–"}</dd>
          </div>
        ))}
      </dl>
      <details className="dedit">
        <summary className="plain dark">Edit</summary>
        <form action={saveDealCard} className="stack">
          {hidden()}
          <OverviewInputs business={b} tracking={row} />
          <SaveButton />
        </form>
      </details>
      {dates ? <p className="dline lsub">{dates}</p> : null}
      {row.next_step ? <p className="dline dclip"><b>Next:</b> {row.next_step}{row.next_due ? ` (by ${when(row.next_due)})` : ""}</p> : null}
      <form action={setStage} className="dstage">
        <StageSelect stages={[...STAGES, PASSED]} current={row.stage} label={`Stage for ${name}`}>{hidden()}</StageSelect>
      </form>
      <CardActions row={row} name={name} hidden={hidden} follow={follow} />
    </article>
  );
}

/** Acquisitions folders not linked to a business yet. Drive is slow, so this streams in after the rest of the page. */
async function UnlinkedFolders({ linked, working }: { linked: Set<string>; working: Row[] }) {
  let unlinked: DriveFolder[] = [];
  try {
    unlinked = (await businessFolders()).filter((f) => !linked.has(f.id));
  } catch {
    return null;  // Drive having a bad moment shouldn't stop the pipeline from showing.
  }
  if (!unlinked.length) return null;
  return (
      <section className="stagesec card">
        <h2>Drive folders not linked yet ({unlinked.length})</h2>
        <p className="lsub">Folders in Acquisitions. Link each one to its business, or add it to the pipeline as a new business.</p>
        {unlinked.map((folder) => (
          <div className="item folderrow" key={folder.id}>
            <a className="ltitle" href={folderLink(folder.id)} target="_blank" rel="noreferrer">{folder.name}{folder.passed ? " (Passed)" : ""}</a>
            {working.length ? (
              <form action={linkFolder} className="actions">
                <input type="hidden" name="folder" value={folder.id} /><input type="hidden" name="folder_name" value={folder.name} />
                <input type="hidden" name="back" value="/pipeline" />
                <select name="id" aria-label={`Business for ${folder.name}`} defaultValue="">
                  <option value="" disabled>It's this business…</option>
                  {working.map((r) => <option key={r.business_id} value={r.business_id}>{nameOf(r.businesses, r).slice(0, 70)}</option>)}
                </select>
                <button type="submit" className="btn">Link</button>
              </form>
            ) : null}
            <form action={addFromFolder} className="actions">
              <input type="hidden" name="folder" value={folder.id} /><input type="hidden" name="folder_name" value={folder.name} />
              <select name="stage" aria-label={`Stage for ${folder.name}`} defaultValue={folder.passed ? PASSED : "Documents in"}>
                {[...STAGES, PASSED].map((s) => <option key={s}>{s}</option>)}
              </select>
              <button type="submit" className="btn">Add as new business</button>
            </form>
            <form action={binFolder} className="folderdel">
              <input type="hidden" name="folder" value={folder.id} /><input type="hidden" name="sure" value="yes" />
              <ConfirmButton question={`Delete the folder ${folder.name}? It goes to the Drive bin with everything in it, and Drive keeps it there for 30 days.`} className="plain danger">Delete folder</ConfirmButton>
            </form>
          </div>
        ))}
      </section>
  );
}

export default async function Pipeline({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const params = await searchParams;
  const stage = params.stage && [...STAGES, PASSED].includes(params.stage) ? params.stage : null;
  const view = stage ? null : params.view && VIEWS[params.view] ? params.view : "active";
  // The quick view is the default; "layout=cards" shows the big cards. Archived businesses always show as cards,
  // which carry Restore and Delete.
  const cards = params.layout === "cards" || view === "archive";
  const base = stage ? stageLink(stage) : view === "active" ? "/pipeline" : `/pipeline?view=${view}`;
  const here = params.layout === "cards" ? `${base}${base.includes("?") ? "&" : "?"}layout=cards` : base;
  const flip = params.layout === "cards" ? base : `${base}${base.includes("?") ? "&" : "?"}layout=cards`;
  // Every query at once: one round trip's wait instead of five in a row.
  const [{ data, error }, { data: unmatchedData }, { data: nameData }, { data: contactData }, { data: threadData }] = await Promise.all([
    db().from("tracking").select("*, businesses(*)").order("updated_at", { ascending: false }),
    db().from("unmatched_mail").select("gmail_id, sent_at, sender, sender_name, subject, snippet")
      .eq("dismissed", false).order("sent_at", { ascending: false }).limit(30),
    db().from("name_suggestions").select("id, business_id, name, source, evidence").eq("status", "new").order("found_at"),
    // Who to follow up with, and the last email thread with them, for each business.
    db().from("contacts").select("business_id, email, name").not("email", "is", null),
    db().from("mail").select("business_id, thread_id, sent_at").not("thread_id", "is", null).order("sent_at", { ascending: false }).limit(1000),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as Row[];
  const live = rows.filter((r) => !r.archived_at);
  // Search: any word Tom remembers (the real name, the listing's, the suburb, the broker, a contact, the note) finds
  // the deal at any stage, passed and archived ones too.
  const q = (params.q ?? "").trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const haystack = (r: Row) => [nameOf(r.businesses, r), r.businesses.name, r.businesses.suburb, r.location, r.product, r.status_note,
    (r.businesses as { seller?: string | null }).seller, r.business_id, r.stage,
    ...(contactData ?? []).filter((c) => c.business_id === r.business_id).flatMap((c) => [c.name, c.email])]
    .filter(Boolean).join(" ").toLowerCase();
  const found = (r: Row) => words.every((w) => haystack(r).includes(w));
  const shown = words.length ? rows.filter(found)
    : rows.filter((r) => (stage ? !r.archived_at && r.stage === stage : VIEWS[view ?? "active"].shows(r)));
  const linked = new Set(rows.map((r) => r.drive_folder_id).filter(Boolean) as string[]);
  const working = live.filter((r) => r.stage !== PASSED && !r.drive_folder_id);
  const unmatched = unmatchedData ?? [];
  const inPipeline = live.filter((r) => r.stage !== PASSED);
  const followFor = (r: Row) => followUpLink(nameOf(r.businesses, r),
    (contactData ?? []).filter((c) => c.business_id === r.business_id),
    (threadData ?? []).find((m) => m.business_id === r.business_id)?.thread_id ?? null);
  const namesFor = (id: string) => ((nameData ?? []) as NameSuggestion[]).filter((n) => n.business_id === id);
  // What waits for Tom on each live business (the Actions box), shown as "2 waiting" on its row.
  const waitingMap = await waitingFor(inPipeline.map((r) => r.business_id), await tomsFollowUps());
  const waiting = new Map([...waitingMap].map(([id, items]) => [id, items.length]));
  const overview = view === "active" || view === "all";
  const groups = words.length ? [...STAGES, PASSED] : stage ? [stage] : view === "archive" ? ["Archived"] : view === "passed" ? [PASSED] : view === "all" || view === "ended" ? [...STAGES, PASSED] : STAGES;

  return (
    <Shell user={user} active="/pipeline">
      <h1>Pipeline</h1>
      <div className="phead">
        <p className="lede">Every business you're working on, and the stage it's at.</p>
        {view !== "archive" ? <nav className="layoutpick" aria-label="Layout">
          <Link href={cards ? flip : here} className={cards ? "chip" : "chip on"} aria-current={cards ? undefined : "page"}>Quick view</Link>
          <Link href={cards ? here : flip} className={cards ? "chip on" : "chip"} aria-current={cards ? "page" : undefined}>Cards</Link>
        </nav> : null}
      </div>
      <form className="psearch" role="search" action="/pipeline">
        <input className="input" type="search" name="q" defaultValue={params.q ?? ""} placeholder="Search: name, suburb, broker, note…" aria-label="Search the pipeline" />
        {params.layout === "cards" ? <input type="hidden" name="layout" value="cards" /> : null}
        <button type="submit" className="btn primary">Search</button>
        {words.length ? <Link href="/pipeline" className="plain dark">Clear</Link> : null}
      </form>
      {words.length ? <p className="lsub psearchsays">{shown.length ? `${shown.length} found for "${params.q}"` : `Nothing found for "${params.q}"`}{shown.some((r) => r.archived_at) ? `. Archived: ${shown.filter((r) => r.archived_at).map((r) => nameOf(r.businesses, r)).join(", ")}` : ""}</p> : null}
      <nav className="stagestrip" aria-label="Views">
        {Object.entries(VIEWS).map(([key, v]) => {
          const plain = key === "active" ? "/pipeline" : `/pipeline?view=${key}`;
          const href = cards && key !== "archive" && params.layout === "cards" ? `${plain}${plain.includes("?") ? "&" : "?"}layout=cards` : plain;
          return <Link key={key} href={href} className={href === here ? "chip on" : "chip"} aria-current={href === here ? "page" : undefined}>
            {v.label} {rows.filter(v.shows).length}</Link>;
        })}
      </nav>
      <nav className="stagestrip" aria-label="One stage">
        {STAGES.map((s) => {
          const count = live.filter((r) => r.stage === s).length;
          const on = s === stage;
          return <Link key={s} href={stageLink(s, params.layout === "cards")} className={`${on ? "chip on" : count ? "chip" : "chip empty"} stagechip`}
            style={{ ["--tone" as string]: tone(s) }} aria-current={on ? "page" : undefined}><i className="qdot" aria-hidden="true" />{s} {count}</Link>;
        })}
      </nav>
      {!cards && shown.length ? <QuickList rows={shown} here={here} groups={groups} waiting={waiting} follow={(r: QuickRow) => followFor(r as Row)} /> : null}
      {cards && groups.map((group) => {
        const inGroup = group === "Archived" ? shown : shown.filter((r) => r.stage === group);
        return inGroup.length ? (
          <section key={group} className="stagesec stageband" style={{ ["--tone" as string]: tone(group) }}>
            <h2><i className="qdot" aria-hidden="true" />{group} <span className="qcount">{inGroup.length}</span>{STAGE_MEANING[group] ? <Info text={STAGE_MEANING[group]} label={`What ${group} means`} /> : null}</h2>
            <div className="dcards">{inGroup.map((row) => <DealCard key={row.business_id} row={row} here={here} names={namesFor(row.business_id)} follow={followFor(row)} />)}</div>
          </section>
        ) : null;
      })}
      {!shown.length && !words.length ? (
        <p className="note">{view === "archive" ? "Nothing archived. Archive a business from its card when it's off the table."
          : stage ? `Nothing at ${stage} right now.` : "Nothing in the pipeline yet. Open a business in Find and give it a stage."}</p>
      ) : null}
      {overview && driveReady() ? (
        <Suspense fallback={<p className="loadingcard">Checking the Drive folders…</p>}>
          <UnlinkedFolders linked={linked} working={working} />
        </Suspense>
      ) : null}
      {overview && unmatched.length ? (
        <section className="stagesec card" id="emails">
          <h2>Emails not matched yet ({unmatched.length})</h2>
          <p className="lsub">Emails in Tom's deals inbox from people who aren't in any business's contacts. Pick the business and the sender becomes its contact, so the next run copies their emails. Not about a deal? Dismiss skips that sender from now on.</p>
          {unmatched.map((m) => (
            <div className="item folderrow" key={m.gmail_id}>
              <span className="ltitle">{m.sender_name || m.sender}{m.subject ? `: ${m.subject}` : ""}<span className="lsub"> {m.sender} · {when(m.sent_at)}</span></span>
              <form action={linkUnmatched} className="actions">
                <input type="hidden" name="gmail_id" value={m.gmail_id} />
                <select name="id" aria-label={`Business for the email from ${m.sender}`} required
                  defaultValue={suggestBusinesses(m, inPipeline.map((r) => ({ id: r.business_id, name: r.businesses.name, display_name: r.display_name })))[0] ?? ""}>
                  <option value="" disabled>It's about…</option>
                  {inPipeline.map((r) => <option key={r.business_id} value={r.business_id}>{nameOf(r.businesses, r).slice(0, 70)}</option>)}
                </select>
                <button type="submit" className="btn">Add as contact</button>
              </form>
              <form action={dismissUnmatched}><input type="hidden" name="gmail_id" value={m.gmail_id} /><button type="submit" className="plain dark">Dismiss</button></form>
            </div>
          ))}
        </section>
      ) : null}
      {overview ? (
      <details className="more stagesec">
        <summary>Add a business that isn't listed</summary>
        <form action={addBusiness} className="fieldgrid">
          <label className="field">Business name<input className="input" name="name" required /></label>
          <label className="field">Location<input className="input" name="location" /></label>
          <label className="field">Link (optional)<input className="input" name="url" type="url" /></label>
          <label className="field">Stage<select name="stage" defaultValue="Approached">{STAGES.map((s) => <option key={s}>{s}</option>)}</select></label>
          <button type="submit" className="btn primary">Add</button>
        </form>
      </details>
      ) : null}
    </Shell>
  );
}
