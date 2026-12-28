"use client";

import { createContext, type ReactNode, Suspense, use, useContext } from "react";
import { giveFeedback } from "@/lib/brain-actions";
import { feedbackKey, type Said } from "@/lib/feedback-key";
import { Thumbs } from "./thumbs";

type All = Promise<Record<string, Said>>;
const Given = createContext<All | null>(null);

/** In the shell of every page: the thumbs already given. The page doesn't wait for them. */
export function FeedbackGiven({ said, children }: { said: All; children: ReactNode }) {
  return <Given.Provider value={said}>{children}</Given.Provider>;
}

type Props = { business: string; agent: string; item: string; about: string; label?: string; hint?: string; story?: string };

/**
 * Thumbs up or down on anything an agent did (a filed email, a note, a stage, a review, Maia's answer). It's saved with
 * the deal, the agent and the exact item, as a lesson for the agents.
 */
export function Feedback(props: Props) {
  return <Suspense fallback={null}><Loaded key={feedbackKey(props.business, props.agent, props.item)} {...props} /></Suspense>;
}

function Loaded({ business, agent, item, about, label, hint, story }: Props) {
  const given = useContext(Given);
  const said = given ? use(given)[feedbackKey(business, agent, item)] ?? null : null;
  return <Thumbs about={about} label={label} hint={hint} said={said} save={(good, why, id) => giveFeedback({ business, agent, item, story, good, why, id })} />;
}
