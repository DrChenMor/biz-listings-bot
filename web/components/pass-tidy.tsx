import Link from "next/link";
import { tidyPassed } from "@/lib/actions";
import { db, link } from "@/lib/db";
import { type HistoryRow, saidPass } from "@/lib/said-pass";
import { tone } from "@/lib/stage-look";
import { SaveButton } from "./save-button";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Perth" });

/**
 * "You already said pass on these": deals still on the list although Tom typed that he's passing, with his own words.
 * Pass or Keep it, one tap each, no tick boxes. A broker who heard from Tom since then gets no second email.
 */
export async function PassTidy({ deals }: { deals: { id: string; name: string; stage: string }[] }) {
  if (!deals.length) return null;
  const ids = deals.map((d) => d.id);
  const { data } = await db().from("activity").select("business_id, who, text, at").in("business_id", ids).in("who", ["Tom", "Chen"])
    .gte("at", new Date(Date.now() - 60 * 864e5).toISOString()).order("at", { ascending: false }).limit(1000);
  const said = saidPass((data ?? []) as HistoryRow[]);
  if (!said.length) return null;
  const { data: sent } = await db().from("mail").select("business_id, sent_at").in("business_id", said.map((s) => s.id)).eq("incoming", false);
  const rows = said.map((s) => ({ ...s, deal: deals.find((x) => x.id === s.id)!, wrote: (sent ?? []).some((m) => m.business_id === s.id && m.sent_at > s.at) }));
  const fields = (r: (typeof rows)[number]) => (
    <><input type="hidden" name="deal" value={r.id} /><input type="hidden" name={`said:${r.id}`} value={r.words} /><input type="hidden" name={`email:${r.id}`} value={r.wrote ? "no" : "yes"} /></>
  );
  return (
    <section className="card tidy" id="tidy" aria-labelledby="tidy-title">
      <div className="tidy-head">
        <h2 id="tidy-title">You said pass on {rows.length === 1 ? "this one" : `these ${rows.length}`}</h2>
        {rows.length > 1 ? <form action={tidyPassed}>{rows.map((r) => <span key={r.id} hidden>{fields(r)}</span>)}<SaveButton>Pass on all {rows.length}</SaveButton></form> : null}
      </div>
      <ul className="tidy-list">
        {rows.map((r) => (
          <li key={r.id} style={{ "--tone": tone(r.deal.stage) } as React.CSSProperties}>
            <span className="tidy-deal">
              <Link href={link(r.id)}>{r.deal.name}</Link>
              <span>&ldquo;{r.words}&rdquo;</span>
              <small>{r.who}, {day(r.at)}{r.wrote ? ". You've written to them since, so no new email." : ""}</small>
            </span>
            <span className="tidy-two">
              <form action={tidyPassed}>{fields(r)}<SaveButton className="btn passbtn">Pass</SaveButton></form>
              <form action={tidyPassed}>{fields(r)}<input type="hidden" name="do" value="keep" /><SaveButton className="btn">Keep it</SaveButton></form>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
