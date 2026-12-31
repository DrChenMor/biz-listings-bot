import Link from "next/link";
import { answerMove, decideDeal, pressButton } from "@/lib/actions";
import { dayLabel } from "@/lib/agenda-rules";
import { link, today } from "@/lib/db";
import { moveButtons } from "@/lib/move-buttons";
import type { DealMove } from "@/lib/next-move-load";
import { Happened } from "./happened";
import { MoveVote } from "./move-vote";
import { SaveButton } from "./save-button";

const ACTION = { decide: decideDeal, stage: pressButton, do: answerMove } as const;
const FIELD = { decide: "choice", stage: "stage", do: "do" } as const;

/** What the Meet button does (Tom, 31 Dec: "what happens when I press it, does it look at my calendar?"). */
export const MEET_SAYS = "Meet writes the broker an email with three times your Google Calendar is free. You read it before it goes.";

/** Whose move it is, in two words. */
export function MoveTag({ move }: { move: DealMove["move"] }) {
  const day = move.until ? dayLabel(move.until, today()) : null;
  const say = move.late ? "Stuck" : move.whose === "agent" ? "The agent's on it" : move.whose === "other" ? (move.state === "meeting" ? day : "Waiting on them")
    : move.until ? `For ${day}` : "Your move";
  return <span className={`nx-tag ${move.late ? "late" : move.whose === "tom" && !move.until ? "you" : "wait"}`}>{say}</span>;
}

/** The answers to the question, each one a button that does it. max: how many fit on a small closed card. */
export function MoveButtons({ deal, back, page = "", max }: { deal: DealMove; back?: string; page?: string; max?: number }) {
  const { move } = deal;
  const home = back ?? `${link(deal.id)}#actions`;
  const all = moveButtons(move);
  // On a small card: the main answer and, when there's one, Pass.
  const buttons = max && all.length > max ? [...all.filter((b) => b.value !== "pass").slice(0, max - 1), ...all.filter((b) => b.value === "pass")] : all;
  const waits = move.whose !== "tom" || Boolean(move.until);
  return (
    <div className={waits ? "nx-buttons quiet" : "nx-buttons"}>
      {buttons.map((b, i) => {
        const look = `btn${b.value === "pass" ? " nx-pass" : i === 0 && !waits ? " primary" : ""}`;
        // A call ends in more than one way, so this one asks which.
        if (b.value === "called") return <Happened key={b.label} id={deal.id} task={{ key: `move:${move.state}`, title: move.text }} label={b.label} main={i === 0 && !waits} plain />;
        return b.how === "go" ? <a key={b.label} className={look} href={`${page}#${b.value}`}>{b.label}</a> : (
          <form key={b.label} action={ACTION[b.how]}>
            <input type="hidden" name="id" value={deal.id} /><input type="hidden" name="back" value={home} />
            <input type="hidden" name="state" value={move.state} /><input type="hidden" name={FIELD[b.how]} value={b.value} />
            <SaveButton className={look}>{b.label}</SaveButton>
          </form>
        );
      })}
    </div>
  );
}

/** The deal's one next move: the question, the fact behind it, and buttons that do it. */
export function NextMove({ deal, email, review, back, page = "" }: { deal: DealMove; email: string | null; review: string | null;
  /** Away from the business's own page: where its buttons come back to, and the page its boxes are on. */
  back?: string; page?: string }) {
  const { move } = deal;
  return (
    <div className="nx">
      <p className="nx-text">{move.text}</p>
      {review ? <p className="nx-review">{review} <a href="#documents">Read the review</a></p> : null}
      <div className="nx-under">
        <p className="nx-why">{move.why}{email && move.state === "reply" ? <> <Link href={email}>Read their email</Link></> : null}</p>
        <MoveVote key={`${move.state}|${move.text}`} id={deal.id} name={deal.name} vote={deal.changed ? null : deal.vote} live={false} />
      </div>
      {move.answers.some((a) => a.key === "meet") ? <p className="nx-why">{MEET_SAYS}</p> : null}
      <MoveButtons deal={deal} back={back} page={page} />
    </div>
  );
}

/** Pass, under the task cards: he can let a business go whatever it's waiting for. */
export function PassButton({ id, back }: { id: string; back: string }) {
  return (
    <form action={answerMove} className="nx-buttons quiet">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="do" value="pass" />
      <SaveButton className="btn nx-pass">Pass</SaveButton>
    </form>
  );
}
