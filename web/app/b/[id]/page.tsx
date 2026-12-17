import Link from "next/link";
import { dial, phones } from "@/lib/phone";
import { notFound } from "next/navigation";
import { AgentCard } from "@/components/agent-card";
import { DocSummary } from "@/components/doc-summary";
import { MeetingCard } from "@/components/meeting-card";
import { AgentFunnel } from "@/components/agent-funnel";
import { ConfirmButton } from "@/components/confirm-button";
import { ActionsBox } from "@/components/actions-box";
import { DealButtonsCard } from "@/components/deal-buttons";
import { DealCardForm } from "@/components/deal-card";
import { OverviewCard } from "@/components/overview";
import { DriveCard } from "@/components/drive-card";
import { FlipbookCard } from "@/components/flipbook-card";
import { CommunicationCard, ContactsCard } from "@/components/mail-cards";
import { ReviewMark } from "@/components/review-mark";
import { NameSuggestion, NameSuggestions } from "@/components/name-suggestions";
import { Shell } from "@/components/shell";
import { StatusNote } from "@/components/status-note";
import { StoryList } from "@/components/story-card";
import { storiesFor } from "@/lib/stories";
import { SaveButton } from "@/components/save-button";
import { Suspense } from "react";
import { addNote, archiveBusiness, deleteBusiness, restoreBusiness, setNextStep } from "@/lib/actions";
import { requireUser } from "@/lib/auth";
import { tomsFollowUps, waitingFor } from "@/lib/waiting-load";
import { Business, BY_HAND, db, Fact, link, nameOf, routeClass, Tracking, when } from "@/lib/db";
import { NotRight } from "@/components/not-right";

export const dynamic = "force-dynamic";

const DRIVE_NOTES: Record<string, string> = {
  disconnected: "Google Drive is disconnected, so nothing was made in Drive. Reconnect it on the Sources page, then try again.",
  failed: "Google Drive didn't make it. Try again in a minute.",
  "no-folder": "Link this business to its Drive folder first.",
};

export default async function BusinessPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const id = decodeURIComponent((await params).id);
  const query = await searchParams;
  const driveNote = DRIVE_NOTES[query.drive ?? ""];
  const draftBlocked = query.draft === "blocked";
  const { data } = await db().from("businesses").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const b = data as Business;
  const { data: track } = await db().from("tracking").select("*").eq("business_id", id).maybeSingle();
  const tracking = track as Tracking | null;
  // Agent steps that belong to a story show in "Agents on this deal"; History keeps people's notes and the rest.
  const [{ data: log }, stories] = await Promise.all([
    db().from("activity").select("*").eq("business_id", id).is("story", null).order("at", { ascending: false }).limit(30),
    storiesFor(id),
  ]);
  const now = Date.now();
  const broker = b.route === "Via broker";
  const name = nameOf(b, tracking);
  const { data: review } = await db().from("reviews").select("mark").eq("business_id", id).maybeSingle();
  const { data: nameData } = await db().from("name_suggestions").select("id, business_id, name, source, evidence").eq("business_id", id).eq("status", "new").order("found_at");
  const followUp = tracking?.stage === "Approached" && !tracking.archived_at
    ? (await tomsFollowUps()).get(id) ?? null : null;
  const waiting = tracking && !tracking.archived_at ? (await waitingFor([id], new Map([[id, followUp]]))).get(id) ?? [] : null;
  const mark = tracking?.archived_at ? "Archived" : tracking?.stage === "Passed" ? "Passed" : tracking ? "In pipeline" : review?.mark ?? "Not reviewed";

  return (
    <Shell user={user} active="/find">
      <Link href="/find">Back to Find</Link>
      <div className="bhead">
        <div>
          <h1>{name}</h1>
          {name !== b.name ? <p className="headline">Listed as: {b.name}</p> : null}
          {tracking && !tracking.archived_at ? <div style={{ margin: "6px 0 10px", maxWidth: 560 }}>
            <StatusNote id={b.id} note={tracking.status_note ?? null} at={tracking.status_note_at ?? null} by={tracking.status_note_by ?? null} />
            <span className="notright-line">
              <NotRight business={b.id} agent="Deal tracker" item={`The note: ${tracking.status_note ?? "(none)"}`} label="The note isn't right?" hint="What's wrong with the note?" />
              <NotRight business={b.id} agent="Deal tracker" item={`The stage: ${tracking.stage}`} label="The stage isn't right?" hint="What's wrong with the stage? e.g. no documents yet" />
            </span></div> : null}
          <p className="lede" style={{ marginBottom: 8 }}>{[b.types[0], b.suburb, b.status].filter(Boolean).join(" · ")}</p>
          <span className="actions"><span className={routeClass(b.route)}>{b.route}</span><ReviewMark key={mark} id={b.id} mark={mark} name={name} /></span>
        </div>
        <div className="actions">
          {phones(b.phone)[0] ? <a className="btn primary" href={`tel:${dial(phones(b.phone)[0])}`}>Call {phones(b.phone)[0]}</a> : null}
          {b.url ? <a className="btn" href={b.url} target="_blank" rel="noreferrer">Original listing</a> : null}
          {b.map_url ? <a className="btn" href={b.map_url} target="_blank" rel="noreferrer">Map</a> : null}
        </div>
      </div>
      {driveNote ? <p className="note warn" role="status">{driveNote}</p> : null}
      {query.drive === "made" && query.file?.startsWith("https://docs.google.com/") ? (
        <p className="note" role="status">Made in the Drive folder. <a href={query.file} target="_blank" rel="noreferrer"><b>Open it</b></a></p>
      ) : null}
      {draftBlocked ? <p className="note warn" role="status">The draft wasn&apos;t made. The Next move card says what&apos;s missing.</p> : null}
      <Suspense fallback={null}><AgentFunnel id={b.id} stage={tracking?.stage ?? null} /></Suspense>
      {stories.length ? (
        <section className="card" id="agents"><h2>Agents on this deal</h2>
          <p className="lsub">Each email, task and enquiry, step by step. Open one to see every step and who did it.</p>
          <StoryList stories={stories} now={now} />
        </section>
      ) : null}
      <NameSuggestions suggestions={(nameData ?? []) as NameSuggestion[]} back={link(b.id)} />
      {tracking?.archived_at ? (
        <div className="note warn archived" role="status">
          <span>Archived {when(tracking.archived_at)}{tracking.archived_by ? ` by ${tracking.archived_by}` : ""}. It's hidden from Pipeline, Today and Find.</span>
          <form action={restoreBusiness}><input type="hidden" name="id" value={b.id} /><button type="submit" className="btn">Restore</button></form>
        </div>
      ) : null}
      {b.same_as ? <p className="note">This is the same business as <Link href={link(b.same_as)}>another listing</Link>, which is the one shown in Find.</p> : null}
      {b.also_on?.length ? <p className="note">Also listed (or posted again) on {b.also_on.map((c, i) => <span key={c.id}>{i ? ", " : ""}{c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.site}{c.where ? ` (${c.where})` : ""}</a> : c.site}</span>)}.</p> : null}
      {broker ? <p className="note">This listing stays with the broker. Contact goes through them.</p> : null}
      {b.route === "Needs a pharmacist" ? <p className="note warn">In WA, only pharmacists and certain companies and partnerships they control can own a pharmacy.</p> : null}
      {b.on_sheet || b.site === BY_HAND ? null : <p className="note warn">This business has left the Sheet, so it may be sold or gone.</p>}
      <div className="twocol">
        <div className="stack">
          {tracking ? <OverviewCard business={b} tracking={tracking} /> : null}
          {tracking ? <Suspense fallback={null}><DocSummary id={b.id} folder={tracking.drive_folder_id ?? null} /></Suspense> : null}
          {tracking ? <Suspense fallback={null}><MeetingCard id={b.id} stage={tracking.stage ?? null} meetingOn={tracking.meeting_on ?? null} /></Suspense> : null}
          <section className="card"><h2>What we know</h2>
            {b.facts.map((f: Fact) => (
              <div className="fact" key={f.label}>
                <span className="flab">{f.label}</span><span className="fval">{f.value}</span>
                <span className="fsrc">{f.source}{f.date ? `, ${f.date}` : ""}</span>
              </div>
            ))}
          </section>
          {b.description ? <section className="card"><h2>In their words</h2><div className="writing">{b.description.replace(/\*\*/g, "")}</div></section> : null}
        </div>
        <div className="stack">
          {waiting ? <ActionsBox business={b} name={name} items={waiting} /> : null}
          {tracking && !tracking.archived_at ? <DealButtonsCard business={b} tracking={tracking} /> : null}
          <DealCardForm business={b} tracking={tracking} />
          {/* Drive and email are the slow parts: the rest of the page shows first, these follow in a moment. */}
          <Suspense fallback={<section className="card loadingcard"><h2>Drive folder</h2>Loading the folder…</section>}>
            <DriveCard business={b} tracking={tracking} />
          </Suspense>
          <Suspense fallback={null}><FlipbookCard id={b.id} tracking={tracking} result={query.flipbook} /></Suspense>
          {tracking ? <Suspense fallback={<section className="card loadingcard"><h2>Contacts</h2>Loading…</section>}>
            <ContactsCard id={b.id} name={name} listed={b.name} /></Suspense> : null}
          <Suspense fallback={null}><CommunicationCard id={b.id} /></Suspense>
          {tracking && !tracking.archived_at ? (
            <div className="dsmall">
              <form action={archiveBusiness}>
                <input type="hidden" name="id" value={b.id} /><input type="hidden" name="move_folder" value="yes" />
                <button type="submit" className="plain dark" title="Takes it off every list and moves its Drive folder to Passed. Restore brings it back.">Archive</button>
              </form>
              <form action={deleteBusiness}>
                <input type="hidden" name="id" value={b.id} /><input type="hidden" name="sure" value="yes" /><input type="hidden" name="back" value="/pipeline" />
                <ConfirmButton className="plain danger" question={b.site === BY_HAND
                  ? `Delete ${name}? Its card, worksheets and notes are removed from the website. The Drive folder stays.`
                  : `Delete ${name}? It leaves the pipeline with its card and worksheets, and is marked Not for us in Find. The Drive folder stays.`}>Delete</ConfirmButton>
              </form>
            </div>
          ) : null}
          {b.kind === "sale" && b.site !== BY_HAND ? <AgentCard business={b} /> : null}
          <section className="card"><h2>Next step</h2>
            <form action={setNextStep} className="stack">
              <input type="hidden" name="id" value={b.id} />
              <label className="field">What's next<input className="input" name="step" defaultValue={tracking?.next_step ?? ""} /></label>
              <label className="field">When<input className="input" type="date" name="due" defaultValue={tracking?.next_due ?? ""} /></label>
              <SaveButton className="btn">Save next step</SaveButton>
            </form>
          </section>
          <section className="card" id="history"><h2>History</h2>
            <form action={addNote} className="actions">
              <input type="hidden" name="id" value={b.id} />
              <input className="input" name="text" aria-label="Add a note" placeholder="Add a note, like a call you made" style={{ flex: "1 1 180px" }} />
              <button type="submit" className="btn">Add</button>
            </form>
            {log?.map((l: any) => <div className="log" key={l.id}><span className="ldate">{when(l.at)} · {l.who}</span>{l.text}</div>)}
          </section>
        </div>
      </div>
    </Shell>
  );
}
