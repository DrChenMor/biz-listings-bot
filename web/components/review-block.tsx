/** The deal analyst's review: recommendation, headline, good, worries, still missing, and what to ask the owner. */
export type Review = {
  recommend: string; headline: string; good: string[]; worries: string[]; missing: string[]; meeting_questions: string[];
  after_meeting?: boolean;
};

const REC: Record<string, string> = {
  meet: "meet the owner", bundle: "build the deal bundle", more_info: "ask for more first", pass: "pass", waiting: "waiting on their answer",
};

function Points({ title, items }: { title: string; items: string[] }) {
  if (!items?.length) return null;
  return <div><h3>{title}</h3><ul className="points">{items.map((item) => <li key={item}>{item}</li>)}</ul></div>;
}

/** short: on a task card, the headline and the counts; the points open with a tap. */
export function ReviewBlock({ review, where, short = false }: { review: Review; where?: string | null; short?: boolean }) {
  const count = (n: number | undefined, word: string) => (n ? `${n} ${word}` : null);
  const cols = (
      <div className="review-cols">
        <Points title="Good" items={review.good} />
        <Points title="Worries" items={review.worries} />
        <Points title="Still missing" items={review.missing} />
        <Points title={review.after_meeting ? "Questions still open" : "Ask the owner"} items={review.meeting_questions} />
      </div>
  );
  return (
    <div className={`review rec-${review.recommend}`}>
      <span className="review-tag">The agent&apos;s review · {REC[review.recommend] ?? review.recommend}</span>
      {where ? <p className="review-where"><b>Where it stands:</b> {where}</p> : null}
      <p className="review-head">{review.headline}</p>
      {short ? <details className="review-why"><summary>{[count(review.good?.length, "good"), count(review.worries?.length, review.worries?.length === 1 ? "worry" : "worries"), count(review.missing?.length, "missing")].filter(Boolean).join(", ") || "See the points"}</summary>{cols}</details> : cols}
    </div>
  );
}
