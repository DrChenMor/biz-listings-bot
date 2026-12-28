import { type ChatMessage, MaiaChat } from "./maia-chat";
import { RefreshWhile } from "./refresh-while";
import { db, link } from "@/lib/db";
import { lookedLine, nextCloudRun, parseAsks, receipt } from "@/lib/desk-asks";
import { ago } from "@/lib/todo-meta";

/**
 * Tom's view of the agents' heartbeat (his recording, 16 Dec: "I need to know when it goes through the emails"): when they
 * last read his email, when they look next, and what today's email turned into.
 */
export async function Heartbeat({ done = 0 }: { done?: number }) {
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
      {done ? ` · ${done} done today` : ""}
    </p>
  );
}

/** Ask Maia for the whole desk: questions, standing orders, or a task for one deal, shown as a chat. */
export async function DeskBox() {
  const now = Date.now();
  const { data } = await db().from("settings").select("value").eq("key", "desk_asks").maybeSingle();
  const asks = parseAsks(data?.value).slice(-12);
  const ids = [...new Set(asks.flatMap((a) => a.deals ?? []))];
  const [{ data: names }, { data: shown }] = ids.length
    ? await Promise.all([db().from("businesses").select("id, name").in("id", ids), db().from("tracking").select("business_id, display_name").in("business_id", ids)])
    : [{ data: [] }, { data: [] }];
  const nameOf = (id: string) => shown?.find((t) => t.business_id === id)?.display_name || names?.find((b) => b.id === id)?.name || id;
  const messages: ChatMessage[] = asks.map((a) => ({
    id: a.id, text: a.text, by: a.by, ago: ago(a.at, now), answer: receipt(a, now), pending: a.status === "new", failed: a.status === "failed", looked: lookedLine(a.looked),
    deals: (a.deals ?? []).map((id) => ({ id, name: nameOf(id).slice(0, 60), href: link(id) })),
    link: a.status === "rule" ? { href: "/lessons", label: "See the rules" }
      : a.status === "task" && a.business_id ? { href: `${link(a.business_id)}#actions`, label: "Open the deal" } : null,
  }));
  return (
    <>
      {messages.some((m) => m.pending) ? <RefreshWhile seconds={10} /> : null}
      <MaiaChat messages={messages} />
    </>
  );
}
