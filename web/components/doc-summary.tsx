import { type Review, ReviewBlock } from "./review-block";
import { Feedback } from "@/components/feedback";
import { RefreshWhile } from "@/components/refresh-while";
import { SaveButton } from "@/components/save-button";
import { decideDeal, requestRead } from "@/lib/actions";
import { db, Evaluation, link, PASSED, when } from "@/lib/db";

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

const shown = (value: unknown) => typeof value === "number" ? `$${value.toLocaleString("en-AU")}` : String(value);

/**
 * What the document reader found in the deal's Drive folder: Gemini's summary, each figure with the file and page it
 * came from, and which blank fields it filled. "Read the documents" asks the next run to read the folder now.
 */
export async function DocSummary({ id, folder }: { id: string; folder: string | null }) {
  const [{ data: row }, { data: asked }, { data: tracked }] = await Promise.all([
    db().from("evaluations").select("summary, analysis, at, filled, files").eq("business_id", id).maybeSingle(),
    db().from("read_requests").select("requested_by, requested_at").eq("business_id", id).maybeSingle(),
    db().from("tracking").select("where_now, stage").eq("business_id", id).maybeSingle(),
  ]);
  const evaluation = row?.summary as Evaluation | undefined;
  const review = row?.analysis as Review | null | undefined;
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
      {review ? <ReviewBlock review={review} where={tracked?.where_now} /> : null}
      {review ? <Feedback business={id} agent="Deal analyst" item={`The review: ${review.headline}`} about="the review" label="The review" hint="What's off? e.g. the profit is wrong" /> : null}
      {review && tracked && tracked.stage !== PASSED ? (
        // Tom decides right here, whatever happened to the task on his list (Tom, 17 Dec). Pass moves it to Passed and
        // opens the email to the broker, ready to send.
        <form action={decideDeal} className="decide review-decide">
          <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={`${link(id)}#documents`} />
          <input className="input" name="note" maxLength={300} placeholder="Anything to add? The agent learns from it (optional)" aria-label="Why" />
          <span className="decide-buttons">
            {(review.after_meeting
              ? [["bundle", "Build the deal bundle"], ["more", "Ask for more first"], ["pass", "Pass and email the broker"]] as const
              : [["meet", "Yes, let's meet"], ["more", "Ask for more first"], ["pass", "Pass and email the broker"]] as const).map(([value, label]) => (
              <button key={value} type="submit" name="choice" value={value}
                className={`btn decide-${value === "bundle" ? "meet" : value}${(review.recommend === "more_info" ? "more" : review.recommend) === value ? " suggested" : ""}`}>
                {label}
              </button>
            ))}
          </span>
        </form>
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
          <Feedback business={id} agent="Document reader" item={`What the documents say: ${evaluation.headline}`} about="what it read" label="What it read" hint="What's off? e.g. the asking price is $350,000" />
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
        <p className="lsub">Gemini reads the IM, P&amp;Ls, tax returns and lease in the Drive folder and writes a summary here, with where each figure came from. New files in the deal's Drive folder are read by themselves within about 30 minutes, from Documents in to Pitch / offer.</p>
      )}
      {folder && !asked ? (
        <form action={requestRead}>
          <input type="hidden" name="id" value={id} />
          <SaveButton className="btn">{evaluation ? "Read them again" : "Read the documents"}</SaveButton>
          <span className="lsub"> Added a file? It's read by itself within about 30 minutes, or press this to read now. About 2 to 10 cents a deal.</span>
        </form>
      ) : null}
    </section>
  );
}
