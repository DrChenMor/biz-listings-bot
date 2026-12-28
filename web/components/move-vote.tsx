"use client";

import { useRouter } from "next/navigation";
import { judgeMove } from "@/lib/next-move-actions";
import { Thumbs } from "./thumbs";

/** Thumbs up or down on one next move while the task manager is on trial. His words stay on the card. */
export function MoveVote({ id, name, vote, live }: { id: string; name: string; vote: { right: boolean; why: string | null } | null; live: boolean }) {
  const router = useRouter();
  return <Thumbs about={`the next move on ${name}`} hint="What should it be?" words said={vote ? { good: vote.right, why: vote.why } : null}
    save={async (good, why) => {
      await judgeMove(id, good, why);
      if (live) router.refresh(); // the counts above. Not on "Not checked yet", where the card would vanish while he types.
      return {};
    }} />;
}
