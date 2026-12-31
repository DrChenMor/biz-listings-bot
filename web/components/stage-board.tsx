import Link from "next/link";
import { daysBetween, type Span } from "@/lib/schedule";
import { STAGE_MEANING, tone } from "@/lib/stage-look";
import { STAGES } from "@/lib/stages";

export type StageRow = { id: string; name: string; stage: string; href: string; who: string; live: boolean; next: string; spans: Span[] };

/** How long it has been at its stage, only when the day it moved there is recorded. */
export function daysHere(spans: Span[], stage: string, today: string): number | null {
  const now = spans[spans.length - 1];
  return now && now.stage === stage && !now.fades ? daysBetween(now.from, today) : null;
}

/**
 * Stages: every business under the stage it's at, furthest along first, with how long it has been there and what
 * happens next. It took the timeline's place (Tom, 31 Dec: "it isn't clear to me what this is and why I need it").
 */
export function StageBoard({ rows, today }: { rows: StageRow[]; today: string }) {
  const groups = [...STAGES].reverse().map((stage) => ({ stage, rows: rows.filter((r) => r.stage === stage) })).filter((g) => g.rows.length);
  if (!groups.length) return <p className="dc-none">No business in the pipeline yet.</p>;
  return (
    <div className="sb">
      {groups.map((g) => {
        const at = STAGES.indexOf(g.stage) + 1;
        return (
          <section key={g.stage} className="sb-group" style={{ "--tone": tone(g.stage) } as React.CSSProperties} aria-label={`${g.stage}: ${g.rows.length}`}>
            <header>
              <h3>{g.stage}<span>{g.rows.length}</span></h3>
              <span className="sb-steps" role="img" aria-label={`Step ${at} of ${STAGES.length}`}>{STAGES.map((s, i) => <i key={s} className={i < at ? "on" : ""} />)}</span>
              <p>{STAGE_MEANING[g.stage]}</p>
            </header>
            <ul>
              {g.rows.map((r) => {
                const days = daysHere(r.spans, r.stage, today);
                return (
                  <li key={r.id}><Link href={r.href}>
                    <b>{r.name}</b>
                    <span className="sb-next">{r.next}</span>
                    <span className="sb-side"><em className={`dc-who${r.live ? " live" : r.who === "You" ? " you" : ""}`}>{r.who}</em><small>{days === null ? "" : days ? `${days} ${days === 1 ? "day" : "days"} here` : "Since today"}</small></span>
                  </Link></li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
