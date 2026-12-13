import { db } from "./db";

/** One tap on the To do list, for the learning log (todo_events). */
export type TodoEvent = {
  by: string; business_id: string | null; item_key: string; item_kind: string; agent_kind?: string | null;
  event: "opened" | "link" | "done" | "skipped" | "undone" | "approved" | "changed" | "declined" | "sign_requested" | "moved" | "decided" | "reviewed";
  title?: string | null; detail?: Record<string, unknown> | null;
  /** When the task appeared, so the log knows how long it waited. */
  since?: string | null;
};

/**
 * Keeps the tap in todo_events. Never stops Tom's tap: a failed write is only reported in the server log.
 */
export async function logTodo({ since, ...event }: TodoEvent): Promise<void> {
  const started = since ? Date.parse(since) : NaN;
  const waited = Number.isFinite(started) ? Math.max(0, Math.round((Date.now() - started) / 1000)) : null;
  const { error } = await db().from("todo_events").insert({ ...event, title: event.title?.slice(0, 300) ?? null, waited_seconds: waited });
  if (error) console.error(`todo_events: ${error.message}`);
}
