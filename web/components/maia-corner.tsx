import { businessStarters, maiaMessages } from "@/lib/maia-load";
import { MaiaFloat } from "./maia-chat";

/** Maia in the corner of every page. Streams in after it, so she never slows a page down. */
export async function MaiaCorner({ user, page, about }: { user: string; page: string; about?: { id: string; name: string } }) {
  const [messages, starters] = await Promise.all([maiaMessages(), about ? businessStarters(about.id) : []]);
  return <MaiaFloat key={about?.id ?? page} messages={messages} user={user} starters={starters} page={page} about={about ?? null} />;
}
