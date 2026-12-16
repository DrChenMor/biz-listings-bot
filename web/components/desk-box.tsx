import Link from "next/link";
import { askDesk } from "@/lib/actions";
import { db, link } from "@/lib/db";
import { nextCloudRun, parseAsks, receipt } from "@/lib/desk-asks";
import { ago } from "@/lib/todo-meta";

/**
 * Tom's view of the agents' heartbeat (his recording, 16 Dec: "I need to know when it goes through the emails"): when they
 * last read his email, when they look next, and what today's email turned into.
 */
export async function Heartbeat() {
  const now = Date.now();
  const dayStart = new Date(new Date(now + 8 * 3600_000).toISOString().slice(0, 10) + "T00:00:00+08:00").toISOString();
  const [{ data: woke }, { data: mail }] = await Promise.all([
    db().from("settings").select("value").eq("key", "agents_woken_at").maybeSingle(),
    db().from("mail").select("gmail_id, checked, filed_at").eq("incoming", true).gte("saved_at", dayStart),
  ]);
  const ids = new Set((mail ?? []).map((m) => m.gmail_id));
  const filed = new Set((mail ?? []).filter((m) => (m.checked === "this" || m.checked === "moved") && m.filed_at).map((m) => m.gmail_id));
  const unsure = new Set((mail ?? []).filter((m) => m.checked === "unsure").map((m) => m.gmail_id));
  const last = woke?.value ?? null;
  return (
    <p className="heartbeat" role="status">
      <span className={last && now - Date.parse(last) < 45 * 60_000 ? "an-dot" : "an-dot late"} aria-hidden="true" />
      {last ? `Agents read your email ${ago(last, now)}` : "Agents haven't run yet"} · next look {nextCloudRun(now)}
      {ids.size ? ` · today ${ids.size} email${ids.size === 1 ? "" : "s"} in: ${filed.size} filed on deals${unsure.size ? `, ${unsure.size} asking you which deal` : ""}` : " · no new email today"}
    </p>
  );
}

/** "Tell the agents" for the whole desk: questions, standing orders, or a task for one deal, each with its receipt. */
export async function DeskBox() {
  const now = Date.now();
  const { data } = await db().from("settings").select("value").eq("key", "desk_asks").maybeSingle();
  const asks = parseAsks(data?.value).slice(-5).reverse();
  const ids = [...new Set(asks.flatMap((a) => a.deals ?? []))];
  const [{ data: names }, { data: shown }] = ids.length
    ? await Promise.all([db().from("businesses").select("id, name").in("id", ids), db().from("tracking").select("business_id, display_name").in("business_id", ids)])
    : [{ data: [] }, { data: [] }];
  const nameOf = (id: string) => shown?.find((t) => t.business_id === id)?.display_name || names?.find((b) => b.id === id)?.name || id;
  return (
    <section className="card deskbox" id="tell">
      <h2>Ask Maia <span className="lsub inline">the agents&apos; manager</span></h2>
      <p className="lsub">Maia runs the agent team. Ask her about the desk (&ldquo;list the Bonza deals&rdquo;), give a standing order (&ldquo;never follow up on weekends&rdquo;), or ask her to get an agent to do something (&ldquo;pass on T &amp; Z&rdquo;, &ldquo;read Photography&apos;s files again&rdquo;): she hands it to the right one.</p>
      <form action={askDesk} className="actions tb-add">
        <input className="input" name="text" maxLength={500} required placeholder="Maia, …" aria-label="Ask Maia" style={{ flex: "1 1 260px" }} />
        <button type="submit" className="btn primary">Send</button>
      </form>
      {asks.length ? (
        <ul className="deskasks">
          {asks.map((a) => (
            <li key={a.id} className={`deskask ${a.status}`}>
              <span className="ltitle">{a.text}</span>
              <span className="lsub">{a.by} · {ago(a.at, now)}</span>
              <span className="deskanswer">{receipt(a, now)}</span>
              {a.deals?.length ? (
                <details className="deskdeals"><summary className="plain dark">Open the {a.deals.length} deal{a.deals.length === 1 ? "" : "s"}</summary>
                  <span className="deskdeallinks">{a.deals.map((id) => <Link key={id} className="chip" href={link(id)}>{nameOf(id).slice(0, 60)}</Link>)}</span>
                </details>
              ) : null}
              {a.status === "rule" ? <Link className="qbtn" href="/lessons">See the rules</Link> : null}
              {a.status === "task" && a.business_id ? <Link className="qbtn" href={`${link(a.business_id)}#actions`}>Open the deal</Link> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
