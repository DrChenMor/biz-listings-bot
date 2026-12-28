/** Maia's chat, ready to show: on the Dashboard and in the corner of every page. Server only. */
import { cache } from "react";
import type { ChatMessage } from "@/components/maia-chat";
import { db, link } from "./db";
import { herWork, parseAsks, receipt, type Starter } from "./desk-asks";
import { ago } from "./todo-meta";

/** The last 12 messages. Read once a page, however many places show them. */
export const maiaMessages = cache(async (): Promise<ChatMessage[]> => {
  const now = Date.now();
  const { data } = await db().from("settings").select("value").eq("key", "desk_asks").maybeSingle();
  const asks = parseAsks(data?.value).slice(-12);
  const ids = [...new Set(asks.flatMap((a) => [...(a.deals ?? []), ...(a.here?.business ? [a.here.business] : [])]))];
  const [{ data: names }, { data: shown }] = ids.length
    ? await Promise.all([db().from("businesses").select("id, name").in("id", ids), db().from("tracking").select("business_id, display_name").in("business_id", ids)])
    : [{ data: [] }, { data: [] }];
  const nameOf = (id: string) => (shown?.find((t) => t.business_id === id)?.display_name || names?.find((b) => b.id === id)?.name || id).slice(0, 60);
  return asks.map((a) => ({
    id: a.id, text: a.text, by: a.by, ago: ago(a.at, now), answer: receipt(a, now), pending: a.status === "new", failed: a.status === "failed", work: herWork(a.looked),
    about: a.here?.business ? nameOf(a.here.business) : null,
    deals: (a.deals ?? []).map((id) => ({ id, name: nameOf(id), href: link(id) })),
    link: a.status === "rule" ? { href: "/lessons", label: "See the rules" }
      : a.status === "task" && a.business_id ? { href: `${link(a.business_id)}#actions`, label: "Open the deal" } : null,
  }));
});

/** Starters on a business's own page, each from something that's really there for her to read. */
export async function businessStarters(id: string): Promise<Starter[]> {
  const count = (table: string) => db().from(table).select("business_id", { count: "exact", head: true }).eq("business_id", id);
  const [{ count: tracked }, { count: emails }, { count: reviews }] = await Promise.all([count("tracking"), count("mail"), count("evaluations")]);
  if (!tracked) return []; // not on the desk yet: she only knows the listing
  return [
    { label: "What's next here?", ask: "What's the next step on this one?" },
    ...(emails ? [{ label: emails === 1 ? "What does the email say?" : `Sum up the ${emails} emails`, ask: emails === 1 ? "What does the email on this one say?" : `Sum up the ${emails} emails on this one.` }] : []),
    ...(reviews ? [{ label: "What did the review find?", ask: "What did the review of this one's documents find?" }] : []),
  ];
}
