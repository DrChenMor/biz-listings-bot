import { removeAway, setAway } from "@/lib/actions";
import { db } from "@/lib/db";

type Spell = { who: string; from: string; until: string };

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short" });

/**
 * Away (Tom and Chen, 17 Dec): one folded line on the Dashboard. While Tom is away the agents hold what would start new
 * conversations in his name, and pick it up when he's back.
 */
export async function AwayBox() {
  const { data } = await db().from("settings").select("value").eq("key", "away").maybeSingle();
  let spells: Spell[] = [];
  try { spells = JSON.parse(String(data?.value ?? "[]")); } catch { spells = []; }
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });
  const list = (Array.isArray(spells) ? spells : []).map((s, i) => ({ ...s, i })).filter((s) => s.until >= today);
  const now = list.filter((s) => s.from <= today);
  const tom = now.find((s) => s.who === "Tom");
  const chen = now.find((s) => s.who === "Chen");
  const line = now.length
    ? `${now.map((s) => `${s.who} away until ${day(s.until)}`).join(", ")}${tom ? ": new enquiries, follow-ups and the morning email wait"
      : chen ? ": the Mac may be off, so site enquiries wait and catch up when it's back" : ""}`
    : list.length ? `Coming up: ${list.map((s) => `${s.who} away ${day(s.from)} to ${day(s.until)}`).join(", ")}` : "Going away? Let the agents know";
  return (
    <details className={`card away${tom ? " on" : ""}`} id="away">
      <summary>
        <span className="away-icon" aria-hidden="true">{tom ? "🌴" : "✈️"}</span>
        <span className="away-line">{line}</span>
      </summary>
      <p className="away-what">While Tom is away the agents start nothing new in his name: no first enquiries, no follow-ups, no morning email. They keep reading, filing and tracking, and drafts wait for his yes. When he&apos;s back it all picks up, and the first morning email covers the whole time away. Chen away: his Mac may be off, so enquiries on the listing sites wait in the queue, and when it&apos;s back on they go two at a time, oldest first, the missed evening site check runs, and a follow-up whose broker answered meanwhile isn&apos;t sent. Everything else runs in the cloud.</p>
      {list.length ? (
        <ul className="away-list">
          {list.map((s) => (
            <li key={s.i}>
              <span><b>{s.who}</b> {day(s.from)} to {day(s.until)}</span>
              <form action={removeAway}><input type="hidden" name="index" value={s.i} />
                <button type="submit" className="plain dark">{s.from <= today ? "Back now" : "Remove"}</button></form>
            </li>
          ))}
        </ul>
      ) : null}
      <form action={setAway} className="away-form">
        <label><span className="lsub">Who</span>
          <select className="input" name="who" defaultValue="Tom"><option>Tom</option><option>Chen</option><option>Both</option></select></label>
        <label><span className="lsub">From</span><input className="input" type="date" name="from" required defaultValue={today} /></label>
        <label><span className="lsub">Last day away</span><input className="input" type="date" name="until" required /></label>
        <button type="submit" className="btn primary">Save</button>
      </form>
    </details>
  );
}
