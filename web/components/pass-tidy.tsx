import Link from "next/link";
import { tidyPassed } from "@/lib/actions";
import { db, link } from "@/lib/db";
import { type HistoryRow, saidPass } from "@/lib/said-pass";
import { tone } from "@/lib/stage-look";
import { SaveButton } from "./save-button";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Perth" });

/**
 * "You already said pass on these": deals still on the list although Tom typed that he's passing, with his own words. One
 * tap moves the ticked ones. A broker who heard from Tom since then gets no second email unless he ticks it.
 */
export async function PassTidy({ deals }: { deals: { id: string; name: string; stage: string }[] }) {
  if (!deals.length) return null;
  const ids = deals.map((d) => d.id);
  const { data } = await db().from("activity").select("business_id, who, text, at").in("business_id", ids).in("who", ["Tom", "Chen"])
    .gte("at", new Date(Date.now() - 60 * 864e5).toISOString()).order("at", { ascending: false }).limit(1000);
  const said = saidPass((data ?? []) as HistoryRow[]);
  if (!said.length) return null;
  const { data: sent } = await db().from("mail").select("business_id, sent_at").in("business_id", said.map((s) => s.id)).eq("incoming", false);
  return (
    <section className="card tidy" id="tidy" aria-labelledby="tidy-title">
      <h2 id="tidy-title">You said pass on {said.length === 1 ? "this one" : `these ${said.length}`}</h2>
      <p className="lsub">The desk didn&apos;t act on it then. Tick what should leave your list. Every email to a broker still waits for your yes.</p>
      <form action={tidyPassed}>
        <ul className="tidy-list">
          {said.map((s) => {
            const d = deals.find((x) => x.id === s.id)!;
            const wrote = (sent ?? []).some((m) => m.business_id === s.id && m.sent_at > s.at);
            return (
              <li key={s.id} style={{ "--tone": tone(d.stage) } as React.CSSProperties}>
                <label className="tidy-deal">
                  <input type="checkbox" name="deal" value={s.id} defaultChecked />
                  <span><b>{d.name}</b><span className="lsub">&ldquo;{s.words}&rdquo; · {s.who}, {day(s.at)}</span></span>
                </label>
                <input type="hidden" name={`said:${s.id}`} value={s.words} />
                <label className="tidy-email"><input type="checkbox" name={`email:${s.id}`} value="yes" defaultChecked={!wrote} /> {wrote ? "Write to them again" : "Email the broker"}</label>
                <Link className="qbtn" href={link(s.id)}>Open</Link>
                <button type="submit" name="keep" value={s.id} className="plain dark">Keep it</button>
              </li>
            );
          })}
        </ul>
        <SaveButton className="btn primary">Move the ticked ones to Passed</SaveButton>
      </form>
    </section>
  );
}
