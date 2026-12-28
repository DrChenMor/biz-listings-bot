import type { CSSProperties } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MoveVote } from "@/components/move-vote";
import { Shell } from "@/components/shell";
import { dayLabel } from "@/lib/agenda-rules";
import { requireUser } from "@/lib/auth";
import { link, today } from "@/lib/db";
import { showTomMoves } from "@/lib/next-move-actions";
import { type DealMove, dealMoves, showsMoves } from "@/lib/next-move-load";
import { SaveButton } from "@/components/save-button";
import { tone } from "@/lib/stage-look";

export const dynamic = "force-dynamic";

const SHOW = { all: "All", unchecked: "Not checked yet", wrong: "Thumbs down", new: "Missing from Tom's list" } as const;
type Show = keyof typeof SHOW;
const checked = (d: DealMove) => Boolean(d.vote) && !d.changed;
const missing = (d: DealMove) => d.move.whose === "tom" && !d.move.until && !d.onList.length;
const FILTER: Record<Show, (d: DealMove) => boolean> = { all: () => true, unchecked: (d) => !checked(d), wrong: (d) => checked(d) && !d.vote!.right, new: missing };

/**
 * The task manager on trial (step 2 of the 28 Dec plan): the one next move of every active deal, beside what's on Tom's
 * list today, for Chen to check against reality. Nothing here acts on a deal, and Tom sees the questions on his business pages only when Chen presses Show Tom.
 */
export default async function NextMoves({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser();
  if (user !== "Chen") redirect("/");
  const asked = (await searchParams).show ?? "all";
  const show: Show = asked in SHOW ? (asked as Show) : "all";
  const day = today();
  const [deals, toTom] = await Promise.all([dealMoves(), showsMoves("Tom")]);
  const shown = deals.filter(FILTER[show]).sort((a, b) => (a.move.until ?? "").localeCompare(b.move.until ?? "") || a.stage.localeCompare(b.stage) || a.name.localeCompare(b.name));
  const groups = [
    { title: "Tom's move now", has: (d: DealMove) => d.move.whose === "tom" && !d.move.until },
    { title: "Tom's move on a later day", has: (d: DealMove) => d.move.whose === "tom" && Boolean(d.move.until) },
    { title: "An agent's move", has: (d: DealMove) => d.move.whose === "agent" },
    { title: "Someone else's move", has: (d: DealMove) => d.move.whose === "other" },
  ];
  return (
    <Shell user={user} active="/agent">
      <h1>Next moves <span className="mv-trial">On trial</span></h1>
      <p className="lede">The one next move on each of {deals.length} active deals. {deals.filter(checked).length} checked. Only you see this page, and nothing on it changes a deal.</p>
      <form action={showTomMoves} className="mv-tom">
        <input type="hidden" name="show" value={toTom ? "no" : "yes"} />
        <span>{toTom ? "Tom sees these questions on the business pages." : "You see these questions on the business pages. Tom doesn't yet."}</span>
        <SaveButton className={toTom ? "btn" : "btn primary"}>{toTom ? "Hide from Tom" : "Show Tom"}</SaveButton>
      </form>
      <nav className="mv-filter" aria-label="Which deals to show">
        {(Object.keys(SHOW) as Show[]).map((k) => (
          <Link key={k} className={k === show ? "chip on" : "chip"} aria-current={k === show ? "page" : undefined} href={k === "all" ? "/next" : `/next?show=${k}`}>{SHOW[k]} ({deals.filter(FILTER[k]).length})</Link>
        ))}
      </nav>
      {groups.map((g) => {
        const mine = shown.filter(g.has);
        return mine.length ? (
          <section key={g.title} className="mv-group">
            <h2>{g.title}: {mine.length}</h2>
            <div className="mv-grid">{mine.map((d) => <MoveCard key={d.id} deal={d} day={day} live={show !== "unchecked"} />)}</div>
          </section>
        ) : null;
      })}
      {shown.length ? null : <p className="card">No deals here.</p>}
    </Shell>
  );
}

function MoveCard({ deal: d, day, live }: { deal: DealMove; day: string; live: boolean }) {
  const m = d.move;
  return (
    <article className="mv-card" style={{ "--tone": tone(d.stage) } as CSSProperties}>
      <Link href={link(d.id)} className="mv-name">{d.name}</Link>
      <span className="mv-tags"><span className="mv-stage">{d.stage}</span>{m.late ? <span className="mv-late">Stuck</span> : null}</span>
      <p className="mv-text">{m.text}</p>
      {m.answers.length ? <p className="mv-answers">Answers: {m.answers.map((a) => a.label).join(" · ")}</p> : null}
      {m.until ? <p className="mv-answers">{{ tom: "Shows up", agent: "Should be done by", other: m.state === "meeting" ? "On" : "Back to Tom if nothing comes" }[m.whose]}: {dayLabel(m.until, day)}</p> : null}
      <p className="mv-why-text">{m.why}</p>
      <p className="mv-list">{d.onList.length ? <><b>On Tom&apos;s list today:</b> {d.onList[0]}{d.onList.length > 1 ? `, and ${d.onList.length - 1} more` : ""}</> : <b>Nothing on Tom&apos;s list today</b>}</p>
      {d.changed ? <p className="mv-why-text">The move has changed since you checked it.</p> : null}
      <MoveVote key={`${m.state}|${m.text}`} id={d.id} name={d.name} vote={d.changed ? null : d.vote} live={live} />
    </article>
  );
}
