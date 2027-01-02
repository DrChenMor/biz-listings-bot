import { wordingQuestion } from "@/lib/wording-actions";
import { MaiaPopup } from "./maia-popup";

/** Maia's question for Tom, when she has one. Streams in after the Dashboard, so it never slows it down. */
export async function MaiaQuestion({ user }: { user: string }) {
  const q = await wordingQuestion().catch(() => null);
  return q ? <MaiaPopup key={q.key} q={q} user={user} /> : null;
}
