import { RefreshWhile } from "@/components/refresh-while";
import { SaveButton } from "@/components/save-button";
import { requestRead } from "@/lib/actions";
import { db, Evaluation, when } from "@/lib/db";

function Points({ title, items }: { title: string; items: string[] }) {
  if (!items?.length) return null;
  return <><h3>{title}</h3><ul className="points">{items.map((item) => <li key={item}>{item}</li>)}</ul></>;
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div className="fact"><span className="flab">{label}</span><span className="fval">{value}</span></div>;
}

const FILLED_LABELS: Record<string, string> = {
  "overview.location": "Location", "overview.product": "Product / service", "overview.selling_reason": "Selling reason",
  "overview.turnover": "Annual turnover", "overview.expenses": "Annual expenses", "overview.profit": "EBITDA / profit",
  "overview.asking_price": "Asking price", "overview.under_management": "Under management",
  "review.business": "Deal Review: business name", "review.product": "Deal Review: product", "review.industry": "Deal Review: industry",
  "review.years": "Deal Review: years in business", "review.team": "Deal Review: team", "review.motivation": "Deal Review: motivation to sell",
  "review.great": "Deal Review: what's great", "review.challenging": "Deal Review: what's challenging",
  "review.monthly_turnover": "Deal Review: monthly turnover", "review.monthly_expenses": "Deal Review: monthly expenses",
};

const REC: Record<string, string> = { meet: "meet the owner", more_info: "ask the broker for more first", pass: "pass" };

const shown = (value: unknown) => typeof value === "number" ? `$${value.toLocaleString("en-AU")}` : String(value);

/**
 * What the document reader found in the deal's Drive folder: Gemini's summary, each figure with the file and page it
 * came from, and which blank fields it filled. "Read the documents" asks the next run to read the folder now.
 */
export async function DocSummary({ id, folder }: { id: string; folder: string | null }) {
  const [{ data: row }, { data: asked }] = await Promise.all([
    db().from("evaluations").select("summary, analysis, at, filled, files").eq("business_id", id).maybeSingle(),
    db().from("read_requests").select("requested_by, requested_at").eq("business_id", id).maybeSingle(),
  ]);
  const evaluation = row?.summary as Evaluation | undefined;
  const review = row?.analysis as { recommend: string; headline: string; good: string[]; worries: string[]; missing: string[]; meeting_questions: string[] } | null | undefined;
  const filled = Object.entries((row?.filled ?? {}) as Record<string, { value: unknown; source: string }>);
  if (!evaluation && !folder) return null;

  return (
    <section className="card" id="documents">
      <h2>Documents read {row?.at ? <span className="lsub inline">{when(row.at)} · {row.files?.length ?? 0} files</span> : null}</h2>
      {asked ? (
        <>
          <RefreshWhile seconds={20} />
          <p className="note" role="status">Reading the documents, asked by {asked.requested_by} {when(asked.requested_at)}. This takes a few minutes; the page updates by itself.</p>
        </>
      ) : null}
      {review ? (
        <div className={`review rec-${review.recommend}`}>
          <span className="review-tag">The agent&apos;s review · {REC[review.recommend] ?? review.recommend}</span>
          <p className="review-head">{review.headline}</p>
          <div className="review-cols">
            <Points title="Good" items={review.good} />
            <Points title="Worries" items={review.worries} />
            <Points title="Still missing" items={review.missing} />
            <Points title="Ask the owner" items={review.meeting_questions} />
          </div>
        </div>
      ) : null}
      {evaluation ? (
        <>
          <p><b>{evaluation.verdict}.</b> {evaluation.headline}</p>
          <Fact label="Asking price" value={evaluation.asking_price} />
          {evaluation.years.map((y) => <Fact key={y.year} label={y.year} value={`Turnover ${y.turnover}, profit ${y.profit}`} />)}
          <Fact label="Adjusted profit" value={evaluation.adjusted_profit} />
          <Fact label="Price to profit" value={evaluation.price_to_profit} />
          <Fact label="Lease" value={evaluation.lease} />
          <Fact label="Staff" value={evaluation.staff} />
          <Fact label="Owner's role" value={evaluation.owner_involvement} />
          <Points title="Strengths" items={evaluation.strengths} />
          <Points title="Risks" items={evaluation.risks} />
          <Points title="Not in the documents" items={evaluation.missing} />
          <Points title="Ask the broker" items={evaluation.questions} />
          {filled.length ? (
            <details className="filled">
              <summary>Filled in {filled.length} blank {filled.length === 1 ? "field" : "fields"} from the documents</summary>
              <ul className="points">
                {filled.map(([key, f]) => <li key={key}><b>{FILLED_LABELS[key] ?? key}:</b> {shown(f.value)} <span className="lsub">({f.source})</span></li>)}
              </ul>
              <p className="lsub">Only fields that were empty. Change any of them on the Overview or the Deal Review.</p>
            </details>
          ) : null}
        </>
      ) : (
        <p className="lsub">Gemini reads the IM, P&amp;Ls, tax returns and lease in the Drive folder and writes a summary here, with where each figure came from. Deals at Documents in are read by themselves.</p>
      )}
      {folder && !asked ? (
        <form action={requestRead}>
          <input type="hidden" name="id" value={id} />
          <SaveButton className="btn">{evaluation ? "Read them again" : "Read the documents"}</SaveButton>
          <span className="lsub"> About 2 to 10 cents a deal, inside the AI budget.</span>
        </form>
      ) : null}
    </section>
  );
}
