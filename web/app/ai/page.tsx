import Link from "next/link";
import { Shell } from "@/components/shell";
import { saveAiPrice, setAiCap, switchAiHelper } from "@/lib/actions";
import { ALL, forecast, monthStart, nextMonthStart, usd } from "@/lib/ai-cost";
import { requireUser } from "@/lib/auth";
import { db, link } from "@/lib/db";

export const dynamic = "force-dynamic";

type Run = {
  at: string; helper: string; provider: string; model: string; business_id: string | null; input_tokens: number; output_tokens: number;
  cache_read_tokens: number; cost_usd: number; saved_usd: number; status: "ok" | "error" | "blocked"; note: string | null;
  businesses: { name: string } | null;
};
type CapRow = { helper: string; monthly_usd: number | null; enabled: boolean };
type PriceRow = {
  model: string; provider: string; input: number; output: number; cache_read: number | null; cache_write: number | null;
  long_over: number | null; long_input: number | null; long_output: number | null; note: string | null; updated_at: string;
};

/** The helpers built so far, shown even before their first run. */
const KNOWN = ["Reply reader", "NDA check", "Evaluation"];

const NOTES: Record<string, string> = {
  badcap: "That cap isn't a number of dollars. Nothing was changed.",
  needcap: "The overall cap can't be blank: it's what keeps spending safe. Nothing was changed.",
  badprice: "A price needs a model, a provider, and dollar amounts for input and output. Nothing was changed.",
};

const perthDay = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(0, 10);
const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

/** What the AI helpers cost, against the monthly cap, for any provider: the CFO view. */
export default async function AiSpending({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const note = NOTES[(await searchParams).saved ?? ""];
  const now = new Date();
  const start = monthStart(now);
  const since = new Date(Math.min(start.getTime(), now.getTime() - 13 * 86400e3));
  const [{ data: runRows }, { data: capRows }, { data: priceRows }] = await Promise.all([
    db().from("ai_runs").select("at, helper, provider, model, business_id, input_tokens, output_tokens, cache_read_tokens, cost_usd, saved_usd, status, note, businesses(name)")
      .gte("at", since.toISOString()).order("at", { ascending: false }).limit(5000),
    db().from("ai_caps").select("helper, monthly_usd, enabled"),
    db().from("ai_prices").select("*").order("provider").order("model"),
  ]);
  const runs = (runRows ?? []) as unknown as Run[];
  const caps = (capRows ?? []) as CapRow[];
  const prices = (priceRows ?? []) as PriceRow[];
  const month = runs.filter((r) => new Date(r.at) >= start);
  const paid = month.filter((r) => r.status !== "blocked");
  const blocked = month.filter((r) => r.status === "blocked");
  const all = caps.find((c) => c.helper === ALL);
  const cap = Number(all?.monthly_usd ?? 0);
  const spent = paid.reduce((sum, r) => sum + Number(r.cost_usd), 0);
  const savedByCache = paid.reduce((sum, r) => sum + Number(r.saved_usd), 0);
  const f = forecast(spent, cap || 1, now);
  const used = cap ? Math.min(100, (spent / cap) * 100) : 0;
  const ahead = cap ? Math.min(100, (f.projected / cap) * 100) : 0;
  const deals = new Map<string, { name: string; cost: number }>();
  for (const r of paid) {
    if (!r.business_id) continue;
    const d = deals.get(r.business_id) ?? { name: r.businesses?.name ?? r.business_id, cost: 0 };
    d.cost += Number(r.cost_usd);
    deals.set(r.business_id, d);
  }
  const dealSpend = [...deals.values()].reduce((sum, d) => sum + d.cost, 0);
  const helpers = [...new Set([...KNOWN, ...caps.filter((c) => c.helper !== ALL).map((c) => c.helper), ...month.map((r) => r.helper)])].map((name) => {
    const mine = paid.filter((r) => r.helper === name);
    const own = caps.find((c) => c.helper === name);
    return { name, spent: mine.reduce((sum, r) => sum + Number(r.cost_usd), 0), runs: mine.length, models: [...new Set(mine.map((r) => r.model))], cap: own?.monthly_usd ?? null, on: own?.enabled ?? true };
  });
  const days = Array.from({ length: 14 }, (_, i) => perthDay(new Date(now.getTime() - (13 - i) * 86400e3).toISOString()));
  const daily = days.map((day) => ({ day, cost: runs.filter((r) => r.status !== "blocked" && perthDay(r.at) === day).reduce((sum, r) => sum + Number(r.cost_usd), 0) }));
  const peak = Math.max(...daily.map((d) => d.cost), 0.000001);
  const resets = new Date(nextMonthStart(now).getTime() + 8 * 3600e3).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
  const toneText = { ok: "On track", warn: "Getting close", over: "Heading over the cap" }[f.tone];

  return (
    <Shell user={user} active="/ai">
      <h1>AI spending</h1>
      <p className="lede">What the AI helpers cost this month, against the cap. Before every AI call the helper checks it would stay under the cap; if not, it doesn&apos;t run.</p>
      {note ? <p className="note warn" role="status">{note}</p> : null}
      {all && !all.enabled ? <p className="note warn">Every AI helper is switched off. Nothing will run until you switch them back on below.</p> : null}
      {blocked.length ? <p className="note warn">{blocked.length === 1 ? "One AI run was" : `${blocked.length} AI runs were`} stopped this month. The reasons are in the list of runs below.</p> : null}

      <section className="card aimonth">
        <div className="aihead">
          <div><span className="statlab">AI this month</span><span className="aibig">{usd(spent)} <span>of {usd(cap)} cap</span></span></div>
          <span className={`aitone ${f.tone}`}>{toneText}</span>
        </div>
        <div className="meter" role="img" aria-label={`${Math.round(used)}% of the cap used; at this pace the month ends at ${usd(f.projected)}`}>
          <div className="meterfill" style={{ width: `${used}%` }} />
          <div className="meterproj" style={{ left: `${ahead}%` }} />
          <div className="meterwarn" />
        </div>
        <div className="meterlabels"><span>{Math.round(used)}% used · resets {resets}</span><span>dashed: where this pace ends · line: 80% warning</span></div>
        <p className="lsub">Day {f.day} of {f.days}. At this pace the month ends at <b>{usd(f.projected)}</b>{f.projected > cap ? ", over the cap: runs will stop before then" : ", under the cap"}.{savedByCache > 0 ? ` Caching saved ${usd(savedByCache)}.` : ""}</p>
      </section>

      <div className="stats">
        <div className="stat"><span className="statnum">{paid.length}</span><span className="statlab">Runs</span></div>
        <div className="stat"><span className="statnum">{paid.length ? usd(spent / paid.length) : "–"}</span><span className="statlab">Average per run</span></div>
        <div className="stat"><span className="statnum">{deals.size ? usd(dealSpend / deals.size) : "–"}</span><span className="statlab">Per deal worked on</span></div>
        <div className="stat"><span className="statnum">{blocked.length}</span><span className="statlab">Stopped by the cap</span></div>
      </div>

      <section className="card" id="caps">
        <h2>Caps and switches</h2>
        <form action={setAiCap} className="actions" style={{ marginBottom: 12 }}>
          <input type="hidden" name="helper" value={ALL} />
          <label htmlFor="capall" className="statlab">Monthly cap for all AI, in US dollars</label>
          <input id="capall" className="input" name="cap" inputMode="decimal" defaultValue={all?.monthly_usd ?? 20} style={{ width: 110 }} />
          <button className="btn" type="submit">Save cap</button>
        </form>
        <div className="tablewrap">
          <table>
            <thead><tr><th scope="col">Helper</th><th scope="col">Model</th><th scope="col">Spent</th><th scope="col">Own cap</th><th scope="col">Runs</th><th scope="col">On</th></tr></thead>
            <tbody>
              {helpers.map((h) => (
                <tr key={h.name}>
                  <td><b>{h.name}</b></td>
                  <td className="fig">{h.models.join(", ") || "–"}</td>
                  <td className="fig">{usd(h.spent)}</td>
                  <td>
                    <form action={setAiCap} className="actions">
                      <input type="hidden" name="helper" value={h.name} />
                      <input className="input aicap" name="cap" inputMode="decimal" defaultValue={h.cap ?? ""} placeholder="none" aria-label={`${h.name}'s own monthly cap`} />
                      <button className="plain dark" type="submit">Save</button>
                    </form>
                  </td>
                  <td className="fig">{h.runs}</td>
                  <td>
                    <form action={switchAiHelper}>
                      <input type="hidden" name="helper" value={h.name} /><input type="hidden" name="on" value={h.on ? "0" : "1"} />
                      <button className={`qbtn${h.on ? "" : " warn"}`} type="submit" aria-label={`${h.on ? "Switch off" : "Switch on"} ${h.name}`}>{h.on ? "On" : "Off"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form action={switchAiHelper} className="actions" style={{ marginTop: 10 }}>
          <input type="hidden" name="helper" value={ALL} /><input type="hidden" name="on" value={all?.enabled === false ? "1" : "0"} />
          <button className={`btn${all?.enabled === false ? " primary" : " danger"}`} type="submit">{all?.enabled === false ? "Switch every AI helper back on" : "Switch off every AI helper"}</button>
          <span className="lsub">A helper&apos;s own cap is on top of the monthly cap; blank means only the monthly cap applies.</span>
        </form>
      </section>

      <div className="aigrid">
        <section className="card">
          <h2>Deals that cost the most</h2>
          {deals.size ? [...deals.entries()].sort((a, b) => b[1].cost - a[1].cost).slice(0, 6).map(([id, d]) => (
            <div className="airow" key={id}><Link href={link(id)}>{d.name}</Link><span className="fig">{usd(d.cost)}</span></div>
          )) : <p className="lsub">No AI work on a deal yet this month.</p>}
        </section>
        <section className="card">
          <h2>Daily spend, last 14 days</h2>
          <div className="bars" role="img" aria-label={`Daily AI spend; today ${usd(daily[13].cost)}`}>
            {daily.map((d) => <div key={d.day} className={d.day === days[13] ? "bar today" : "bar"} style={{ height: `${Math.max(2, (d.cost / peak) * 100)}%` }} title={`${d.day}: ${usd(d.cost)}`} />)}
          </div>
          <p className="lsub">Today {usd(daily[13].cost)} · busiest day {usd(Math.max(...daily.map((d) => d.cost)))}</p>
        </section>
      </div>

      <section className="card" style={{ marginTop: 14 }}>
        <h2>Latest runs</h2>
        {month.length ? (
          <div className="tablewrap">
            <table>
              <thead><tr><th scope="col">When</th><th scope="col">Helper</th><th scope="col">Deal</th><th scope="col">Tokens in / out</th><th scope="col">Cost</th></tr></thead>
              <tbody>
                {month.slice(0, 20).map((r, i) => (
                  <tr key={`${r.at}-${i}`}>
                    <td className="fig">{new Date(r.at).toLocaleString("en-AU", { timeZone: "Australia/Perth", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</td>
                    <td>{r.helper}<div className="lsub">{r.model}</div></td>
                    <td>{r.business_id ? <Link href={link(r.business_id)}>{r.businesses?.name ?? r.business_id}</Link> : "–"}</td>
                    <td className="fig">{r.status === "blocked" ? "–" : `${tokens(r.input_tokens + r.cache_read_tokens)} / ${tokens(r.output_tokens)}`}</td>
                    <td className="fig">{r.status === "blocked" ? <span className="pill r-private" title={r.note ?? ""}>Stopped: {r.note}</span> : r.status === "error" ? <span title={r.note ?? ""}>{usd(r.cost_usd)} · failed</span> : usd(r.cost_usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="lsub">No AI runs yet this month. Each run will show here with what it cost.</p>}
      </section>

      <section className="card" id="prices" style={{ marginTop: 14 }}>
        <h2>Prices</h2>
        <p className="lsub">US dollars per million tokens, for any provider. A model without a price here can&apos;t run, so nothing is spent at an unknown price. Past runs keep the price they ran at.</p>
        <div className="tablewrap">
          <table>
            <thead><tr><th scope="col">Model</th><th scope="col">Provider</th><th scope="col">Input</th><th scope="col">Output</th><th scope="col">Cache read</th><th scope="col">Cache write</th><th scope="col">Long prompts</th></tr></thead>
            <tbody>
              {prices.map((p) => (
                <tr key={p.model}>
                  <td><b>{p.model}</b></td><td>{p.provider}</td>
                  <td className="fig">${p.input}</td><td className="fig">${p.output}</td>
                  <td className="fig">{p.cache_read != null ? `$${p.cache_read}` : "–"}</td><td className="fig">{p.cache_write != null ? `$${p.cache_write}` : "–"}</td>
                  <td className="fig">{p.long_over ? `over ${tokens(p.long_over)}: $${p.long_input} / $${p.long_output}` : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="more" style={{ marginTop: 10 }}>
          <summary>Add or change a price</summary>
          <form action={saveAiPrice} className="aiprice">
            <label>Model id<input className="input" name="model" required placeholder="gemini-3-flash" /></label>
            <label>Provider<select name="provider" defaultValue="google"><option value="anthropic">Anthropic</option><option value="google">Google</option><option value="openai">OpenAI</option><option value="other">Other</option></select></label>
            <label>Input $<input className="input" name="input" inputMode="decimal" required /></label>
            <label>Output $<input className="input" name="output" inputMode="decimal" required /></label>
            <label>Cache read $<input className="input" name="cache_read" inputMode="decimal" placeholder="optional" /></label>
            <label>Cache write $<input className="input" name="cache_write" inputMode="decimal" placeholder="optional" /></label>
            <label>Long prompt over (tokens)<input className="input" name="long_over" inputMode="numeric" placeholder="optional" /></label>
            <label>Long input $<input className="input" name="long_input" inputMode="decimal" placeholder="optional" /></label>
            <label>Long output $<input className="input" name="long_output" inputMode="decimal" placeholder="optional" /></label>
            <button className="btn" type="submit">Save price</button>
          </form>
          <p className="lsub">Use the model id exactly as the provider writes it. The same id replaces its old price.</p>
        </details>
      </section>
    </Shell>
  );
}
