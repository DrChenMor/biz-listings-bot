import { Bot, CalendarDays, Calculator, Ellipsis, FileText, Flag, FolderOpen, History, Mail, Store, Users } from "lucide-react";
import type { CSSProperties } from "react";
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
import { DealCardForm, WorksheetsCard } from "@/components/deal-card";
import { Fold } from "@/components/fold";
import { OverviewCard } from "@/components/overview";
import { DriveCard } from "@/components/drive-card";
import { FilesBox, GlanceBox } from "@/components/deal-side";
import { PlannedLine } from "@/components/later";
import { stageHistory } from "@/lib/stage-history";
import { todoMeta } from "@/lib/todo-meta";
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
import { readPlans, tomsFollowUps, waitingFor } from "@/lib/waiting-load";
import { Business, BY_HAND, db, dealCard, Fact, link, money, nameOf, PASSED, STAGES, today, Tracking, when } from "@/lib/db";
import { senderName } from "@/lib/waiting";
import { dealMoves, showsMoves } from "@/lib/next-move-load";
import { tone } from "@/lib/stage-look";
import { Feedback } from "@/components/feedback";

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
  const name = nameOf(b, tracking);
  const live = Boolean(tracking && !tracking.archived_at);
  const [{ data: review }, { data: nameData }, { data: ev }, { data: mail, count: mails }, { data: people }, { data: notes }, moves, spansOf, plans] = await Promise.all([
    db().from("reviews").select("mark").eq("business_id", id).maybeSingle(),
    db().from("name_suggestions").select("id, business_id, name, source, evidence").eq("business_id", id).eq("status", "new").order("found_at"),
    db().from("evaluations").select("summary, analysis, at, files").eq("business_id", id).maybeSingle(),
    db().from("mail").select("gmail_id, sender, incoming, sent_at", { count: "exact" }).eq("business_id", id).order("sent_at", { ascending: false }).limit(20),
    db().from("contacts").select("name, email, phone").eq("business_id", id).order("added_at"),
    db().from("meeting_notes").select("id").eq("business_id", id).limit(1),
    // The page still opens if the next move can't be worked out: its tasks show as before.
    live ? showsMoves(user).then((on) => (on ? dealMoves(id) : [])).catch((e) => { console.error("next move", e); return []; }) : [],
    tracking ? stageHistory([{ business_id: id, stage: tracking.stage }]) : new Map(),
    live ? readPlans() : [],
  ]);
  const followUp = tracking?.stage === "Approached" && live ? (await tomsFollowUps()).get(id) ?? null : null;
  const every = live ? (await waitingFor([id], new Map([[id, followUp]]), true)).get(id) ?? [] : null;
  const waiting = every?.filter((w) => !w.due || w.due <= today()) ?? null;
  // What he put off: it isn't on the list, but it's never out of sight here.
  const question = plans.find((p) => p.id === id && p.due > today() && p.key === `move:${moves[0]?.move.state}`);
  const later = [...(every ?? []).filter((w) => w.due && w.due > today()).map((w) => ({ key: w.key, day: w.due!, title: todoMeta(w, link(id)).title })),
    ...(question ? [{ key: question.key, day: question.due, title: question.title }] : [])];
  const mark = tracking?.archived_at ? "Archived" : tracking?.stage === "Passed" ? "Passed" : tracking ? "In pipeline" : review?.mark ?? "Not reviewed";

  // What each closed row says about its inside.
  const day = (at: string) => when(at).replace(` ${new Date(now).getFullYear()}`, "");
  const read = (ev?.analysis ?? null) as { headline?: string } | null;
  const said = read?.headline ?? (ev?.summary as { headline?: string } | null)?.headline ?? null;
  const last = mail?.[0];
  const theirs = mail?.find((m) => m.incoming);
  const card = dealCard(b, tracking);
  const figures = [card.asking ? `Asking ${money(card.asking)}` : null, card.profit ? `profit ${money(card.profit)}` : null].filter(Boolean).join(", ");
  const phone = phones(b.phone)[0];
  const met = STAGES.indexOf(tracking?.stage ?? "") >= STAGES.indexOf("First meet") || Boolean(tracking?.meeting_on) || Boolean(notes?.length);
  const elsewhere = b.also_on ?? [];
  const canAgent = b.kind === "sale" && b.site !== BY_HAND;

  return (
    <Shell user={user} active={tracking ? "/pipeline" : "/find"} about={{ id: b.id, name }}>
      <div className="bp" key={b.id}>
      <Link href={tracking ? "/pipeline" : "/find"} className="bp-back">{tracking ? "Pipeline" : "Find"}</Link>
      <header className="bp-head">
        <h1>{name}</h1>
        <div className="bp-links">
          {phone ? <a className="btn" href={`tel:${dial(phone)}`} title={phone}>Call</a> : null}
          {b.url ? <a className="btn" href={b.url} target="_blank" rel="noreferrer">Listing</a> : null}
          {b.map_url ? <a className="btn" href={b.map_url} target="_blank" rel="noreferrer">Map</a> : null}
        </div>
        <p className="bp-line">
          {live ? <a href="#stage" className="bp-stage" style={{ "--tone": tone(tracking!.stage) } as CSSProperties}>{tracking!.stage}</a>
            : <ReviewMark key={mark} id={b.id} mark={mark} name={name} />}
          <span>{[b.suburb, b.route, b.status === "For sale" ? null : b.status].filter(Boolean).join(" · ")}</span>
        </p>
        {live ? (
          <div className="bp-note">
            <StatusNote compact id={b.id} note={tracking!.status_note ?? null} at={tracking!.status_note_at ?? null} by={tracking!.status_note_by ?? null} />
            {tracking!.status_note ? <Feedback business={b.id} agent="Deal tracker" item={`The note: ${tracking!.status_note}`} about="the note" hint="What's off in the note?" /> : null}
          </div>
        ) : null}
      </header>

      {driveNote ? <p className="note warn" role="status">{driveNote}</p> : null}
      {query.drive === "made" && query.file?.startsWith("https://docs.google.com/") ? (
        <p className="note" role="status">Made in the Drive folder. <a href={query.file} target="_blank" rel="noreferrer"><b>Open it</b></a></p>
      ) : null}
      {query.draft === "nudge" ? <p className="note" role="status">That email already went to them this week, so I didn&apos;t write a second one. You can call, or <a href="#mail">read the emails</a>.</p>
        : query.draft === "write" ? <p className="note warn" role="status">The email couldn&apos;t be started. Try again in a minute.</p>
        : draftBlocked ? <p className="note warn" role="status">The draft wasn&apos;t made. <a href="#stage">Stage and next step</a> says what&apos;s missing.</p> : null}
      {tracking?.archived_at ? (
        <div className="note warn archived" role="status">
          <span>Archived {when(tracking.archived_at)}{tracking.archived_by ? ` by ${tracking.archived_by}` : ""}. It's hidden from Pipeline, Today and Find.</span>
          <form action={restoreBusiness}><input type="hidden" name="id" value={b.id} /><button type="submit" className="btn">Restore</button></form>
        </div>
      ) : null}
      {b.on_sheet || b.site === BY_HAND ? null : <p className="note warn">The listing is gone from its site, so it may be sold.</p>}
      {b.route === "Needs a pharmacist" ? <p className="note warn">In WA, only pharmacists and certain companies and partnerships they control can own a pharmacy.</p> : null}
      <NameSuggestions suggestions={(nameData ?? []) as NameSuggestion[]} back={link(b.id)} />

      <div className="bp-grid">
      <div className="bp-now">
      {waiting ? <ActionsBox business={b} name={name} items={waiting} deal={question || later.some((p) => p.title === moves[0]?.move.text) ? null : moves[0] ?? null} stage={tracking!.stage}
        email={theirs ? `/mail/${theirs.gmail_id}` : null} review={read?.headline ?? null} /> : null}
      {later.map((p) => <PlannedLine key={p.key} task={{ id: b.id, key: p.key, title: p.title }} day={p.day} />)}
      </div>
      <aside className="bp-side">
        <FilesBox id={b.id} tracking={tracking} />
        <GlanceBox business={b} tracking={tracking} person={people?.[0] ?? null} spans={spansOf.get(id) ?? []} today={today()} where={tracking?.where_now?.replace(/ Tom next: .*$/, "") || null} />
      </aside>

      <div className="folds">
        {tracking && (ev || tracking.drive_folder_id) ? (
          <Fold id="review" anchors={["documents"]} icon={<FileText />} title="Review and documents" summary={said ?? (ev ? `Read ${day(ev.at)}` : "Nothing read yet")}>
            <Suspense fallback={<p className="lsub">Loading…</p>}><DocSummary id={b.id} folder={tracking.drive_folder_id ?? null} /></Suspense>
          </Fold>
        ) : null}
        {tracking && met ? (
          <Fold id="after-meeting" anchors={["meeting"]} icon={<CalendarDays />} title="Meeting" summary={notes?.length ? "Your notes are in" : tracking.meeting_on ? day(tracking.meeting_on) : "Add your notes"}>
            <Suspense fallback={<p className="lsub">Loading…</p>}><MeetingCard id={b.id} stage={tracking.stage ?? null} meetingOn={tracking.meeting_on ?? null} /></Suspense>
          </Fold>
        ) : null}
        {mails ? (
          <Fold id="mail" icon={<Mail />} title="Emails" summary={`${mails}, last ${last!.incoming ? `from ${senderName(last!.sender ?? "") || "them"}` : "from Tom"} ${day(last!.sent_at)}`}>
            <Suspense fallback={<p className="lsub">Loading…</p>}><CommunicationCard id={b.id} /></Suspense>
          </Fold>
        ) : null}
        {tracking ? (
          <Fold id="people" anchors={["contacts"]} icon={<Users />} title="Contacts" summary={people?.length ? people.map((p) => p.name || p.email || p.phone).slice(0, 2).join(", ") + (people.length > 2 ? ` and ${people.length - 2} more` : "") : "No one yet, so their emails aren't copied"}>
            <Suspense fallback={<p className="lsub">Loading…</p>}><ContactsCard id={b.id} name={name} listed={b.name} /></Suspense>
          </Fold>
        ) : null}
        {tracking ? (
          <Fold id="files" anchors={["flipbook"]} start={Boolean(query.flipbook)} icon={<FolderOpen />} title="All files" summary={tracking.drive_folder_id ? "New Sheet or Doc, and flipbooks to PDF" : "No Drive folder yet: the first file makes it"}>
            <Suspense fallback={<p className="lsub">Loading the folder…</p>}><DriveCard business={b} tracking={tracking} /></Suspense>
            <Suspense fallback={null}><FlipbookCard id={b.id} tracking={tracking} result={query.flipbook} /></Suspense>
          </Fold>
        ) : null}
        {tracking ? (
          <Fold id="numbers" icon={<Calculator />} title="Numbers and worksheets" summary={figures || "Nothing filled in yet"}>
            <OverviewCard business={b} tracking={tracking} />
            <WorksheetsCard business={b} />
          </Fold>
        ) : null}
        <Fold id="stage" icon={<Flag />} title={tracking ? "Stage and next step" : "Add to the pipeline"}
          summary={tracking ? tracking.next_step || (tracking.approached_on ? `Approached ${day(tracking.approached_on)}` : `At ${tracking.stage}`) : "Its stage and what we know"}>
          {live ? <Feedback business={b.id} agent="Deal tracker" item={`The stage: ${tracking!.stage}`} about="the stage" label={`${tracking!.stage} is right`} hint="What's off? e.g. no documents yet" /> : null}
          <DealCardForm business={b} tracking={tracking} />
          {live && tracking!.stage !== PASSED ? <DealButtonsCard business={b} tracking={tracking!} /> : null}
          {tracking ? (
            <section className="card"><h2>Next step</h2>
              <form action={setNextStep} className="stack">
                <input type="hidden" name="id" value={b.id} />
                <label className="field">What's next<input className="input" name="step" defaultValue={tracking.next_step ?? ""} /></label>
                <label className="field">When<input className="input" type="date" name="due" defaultValue={tracking.next_due ?? ""} /></label>
                <SaveButton>Save next step</SaveButton>
              </form>
            </section>
          ) : null}
        </Fold>
        <Fold id="listing" start={!tracking} icon={<Store />} title="The listing" summary={[b.types[0], b.facts.length ? `${b.facts.length} ${b.facts.length === 1 ? "fact" : "facts"}` : null].filter(Boolean).join(", ") || b.name}>
          {name !== b.name ? <p className="lsub">Listed as: {b.name}</p> : null}
          {b.route === "Via broker" ? <p className="lsub">This listing stays with the broker. Contact goes through them.</p> : null}
          {b.same_as ? <p className="lsub">This is the same business as <Link href={link(b.same_as)}>another listing</Link>, which is the one shown in Find.</p> : null}
          {elsewhere.length ? <p className="lsub">Also listed (or posted again) on {elsewhere.map((c, i) => <span key={c.id}>{i ? ", " : ""}{c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.site}{c.where ? ` (${c.where})` : ""}</a> : c.site}</span>)}.</p> : null}
          <section className="card"><h2>What we know</h2>
            {b.facts.map((f: Fact) => (
              <div className="fact" key={f.label}>
                <span className="flab">{f.label}</span><span className="fval">{f.value}</span>
                <span className="fsrc">{f.source}{f.date ? `, ${f.date}` : ""}</span>
              </div>
            ))}
          </section>
          {b.description ? <section className="card"><h2>In their words</h2><div className="writing">{b.description.replace(/\*\*/g, "")}</div></section> : null}
        </Fold>
        {stories.length || canAgent ? (
          <Fold id="agents" icon={<Bot />} title="What the agents did" summary={stories.length ? `${stories.length} job${stories.length === 1 ? "" : "s"}, last: ${stories[0].title}` : "Nothing yet"}>
            <Suspense fallback={null}><AgentFunnel id={b.id} stage={tracking?.stage ?? null} /></Suspense>
            {stories.length ? <StoryList stories={stories} now={now} /> : null}
            {canAgent ? <AgentCard business={b} /> : null}
          </Fold>
        ) : null}
        <Fold id="history" icon={<History />} title="History and notes" summary={log?.[0] ? `${day(log[0].at)}: ${log[0].text}` : "Add a note, like a call you made"}>
          <form action={addNote} className="nx-tell">
            <input type="hidden" name="id" value={b.id} />
            <input className="input" name="text" aria-label="Add a note" placeholder="Add a note, like a call you made" />
            <button type="submit" className="btn primary">Add</button>
          </form>
          <div>{log?.map((l: any) => <div className="log" key={l.id}><span className="ldate">{when(l.at)} · {l.who}</span>{l.text}</div>)}</div>
        </Fold>
        {live ? (
          <Fold id="more" icon={<Ellipsis />} title="Archive or delete">
            <div className="actions">
              <form action={archiveBusiness}>
                <input type="hidden" name="id" value={b.id} /><input type="hidden" name="move_folder" value="yes" />
                <button type="submit" className="btn">Archive</button>
              </form>
              <form action={deleteBusiness}>
                <input type="hidden" name="id" value={b.id} /><input type="hidden" name="sure" value="yes" /><input type="hidden" name="back" value="/pipeline" />
                <ConfirmButton className="btn danger" question={b.site === BY_HAND
                  ? `Delete ${name}? Its card, worksheets and notes are removed from the website. The Drive folder stays.`
                  : `Delete ${name}? It leaves the pipeline with its card and worksheets, and is marked Not for us in Find. The Drive folder stays.`}>Delete</ConfirmButton>
              </form>
            </div>
            <p className="lsub">Archive takes it off every list and moves its Drive folder to Passed. Restore brings it back.</p>
          </Fold>
        ) : null}
      </div>
      </div>
      </div>
    </Shell>
  );
}
