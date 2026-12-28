import { db } from "./db";

/**
 * One line for the Dashboard when the Mac Sender's runs keep breaking, from Maia's half-hourly check-up (bizbot/broker/checkup.py).
 * On 28 Dec every send failed for nine hours and nothing on the desk said so.
 */
export async function sendingAlarm(): Promise<string | null> {
  const { data } = await db().from("settings").select("value").eq("key", "desk_health").maybeSingle();
  const health = JSON.parse(data?.value || "{}") as { problems?: { key: string; agent: string; what: string }[] };
  const p = health.problems?.find((x) => x.key.startsWith("broke:Sender:"));
  return p ? `Sending enquiries keeps failing. ${p.what}.` : null;
}
