/**
 * Tom's email signature, for the emails the desk sends from his Gmail. Gmail adds his signature only when he writes in
 * Gmail itself, not when an email goes through the Gmail API, so the desk adds it on the way out. It's learned from the
 * emails Tom wrote by hand (the email copier keeps them), so it's never written in this public repository and follows
 * Tom when he changes it. The saved email keeps no signature: the agent compares Tom's edits with its own words.
 */

/** The signature at the end of an email Tom wrote: from his full name to the end, before any quoted earlier email. */
export function signatureFrom(body: string, fullName: string): string | null {
  const lines = body.replace(/\r/g, "").split("\n");
  const plain = (line: string) => line.replace(/^\s*\*+|\*+\s*$/g, "").trim();
  const start = lines.findIndex((line) => plain(line) === fullName);
  if (start < 0) return null;
  const kept: string[] = [];
  for (const line of lines.slice(start)) {
    const text = plain(line);
    if (/^On .+wrote:$/.test(text) || /^(>|-{2,}|_{3,}|From:)/.test(text)) break;
    if (text) kept.push(text);
    if (kept.length >= 10) break;
  }
  return kept.length >= 2 ? kept.join("\n") : null;
}

/** The email with the signature at its end, taking the place of a bare first name ("Thanks,\nTom"). */
export function withSignature(body: string, signature: string | null): string {
  if (!signature) return body;
  const full = signature.split("\n")[0];
  const text = body.replace(/\s+$/, "");
  if (text.includes(full)) return body;
  const first = full.split(" ")[0];
  const lines = text.split("\n");
  const last = lines.at(-1)?.trim() ?? "";
  if (last === first || last === full) return `${lines.slice(0, -1).join("\n")}\n\n${signature}`;
  return `${text}\n\n${signature}`;
}

/** Tom's signature as it is in his latest hand-written emails, or null when none has been copied yet. */
export async function tomsSignature(): Promise<string | null> {
  const { db } = await import("./db");
  const { data: me } = await db().from("google_connections").select("email").limit(1).maybeSingle();
  if (!me?.email) return null;
  const { data } = await db().from("mail").select("body, sender").eq("incoming", false).ilike("sender", `%${me.email}%`)
    .order("sent_at", { ascending: false }).limit(20);
  for (const m of data ?? []) {
    const name = /^\s*"?([^"<]+?)"?\s*</.exec(m.sender ?? "")?.[1]?.trim();
    const found = name && name.includes(" ") ? signatureFrom(m.body ?? "", name) : null;
    if (found) return found;
  }
  return null;
}
