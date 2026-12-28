import { MaiaChat } from "./maia-chat";
import { RefreshWhile } from "./refresh-while";
import { db } from "@/lib/db";
import { nextCloudRun, type Starter } from "@/lib/desk-asks";
import { maiaMessages } from "@/lib/maia-load";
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
export async function DeskBox({ user, starters }: { user: string; starters: Starter[] }) {
  const messages = await maiaMessages();
  return (
    <>
      {messages.some((m) => m.pending) ? <RefreshWhile seconds={10} /> : null}
      <MaiaChat messages={messages} user={user} starters={starters} />
    </>
  );
}
