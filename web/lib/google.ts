/**
 * "Connect Google Drive": Tom signs in once, and the website can then save files into the Acquisitions folders as Tom.
 * Reading folders stays with the robot account (lib/drive.ts). Needs GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.
 * Server only.
 */
import { type EmailFile, rawEmail } from "./raw-email";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { db } from "./db";
import { logEvent } from "./log";

// Drive for the deal folders; Gmail to send the replies Tom says yes to at once, in their thread.
// Drive: files in the deal folders. Gmail send: the emails Tom says yes to go at once. Gmail read: the agents read broker
// mail directly (later, in place of the copier's hourly copy). Calendar: the after-meeting agent sees when Tom met an
// owner, and the agent can put a meeting Tom agreed to in his calendar.
const SCOPES = "openid email https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/gmail.send "
  + "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/calendar.events";

/** What each permission is for, in the order the Sources page lists them. */
export const PERMISSIONS: { scope: string; name: string; why: string }[] = [
  { scope: "auth/drive", name: "Google Drive", why: "Save worksheets, flipbook PDFs and broker files into each deal's folder" },
  { scope: "gmail.send", name: "Send email", why: "The emails you say yes to go from your Gmail the moment you press Send now" },
  { scope: "gmail.readonly", name: "Read email", why: "The agents read a broker's reply straight away, not on the copier's next hourly run" },
  { scope: "gmail.modify", name: "Tidy email", why: "The inbox agent files each deal's emails under a Deal desk label, and moves the ones that need nothing from you out of the inbox" },
  { scope: "calendar.events", name: "Calendar", why: "The after-meeting agent sees when you met an owner, and can add a meeting you agreed to" },
];
const GOOGLE_DOC = "application/vnd.google-apps.document";

export type Connection = { email: string; connected_by: string; connected_at: string };

/** Google no longer accepts the connection: it expired, or was removed in the Google account. Reconnecting fixes it. */
export class DriveDisconnected extends Error {
  constructor() {
    super("Google Drive is disconnected. Reconnect it on the Sources page (sign in as contacttomharari@gmail.com).");
  }
}

export function connectReady(): boolean {
  return Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET);
}

/** The refresh token is stored encrypted, with a key made from APP_SECRET. */
function cipherKey(): Buffer {
  return createHash("sha256").update(`${process.env.APP_SECRET}:google-drive`).digest();
}

function seal(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cipherKey(), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}

function unseal(sealed: string): string {
  const [iv, tag, body] = sealed.split(".").map((part) => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", cipherKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

export function signInLink(redirectUri: string, state: string): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: process.env.GOOGLE_OAUTH_CLIENT_ID ?? "", redirect_uri: redirectUri, response_type: "code", scope: SCOPES,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  })}`;
}

async function tokenCall(params: Record<string, string>) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_OAUTH_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? "", ...params }),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(`Google said no: ${data.error_description ?? data.error}`), { code: data.error });
  return data;
}

/** Finish the sign-in: keep the refresh token and note whose Drive it is. */
export async function finishSignIn(code: string, redirectUri: string, who: string): Promise<string> {
  const data = await tokenCall({ code, redirect_uri: redirectUri, grant_type: "authorization_code" });
  if (!data.refresh_token) throw new Error("Google didn't give lasting access. Remove Deal desk in your Google account's third-party access, then connect again.");
  const email = JSON.parse(Buffer.from(String(data.id_token).split(".")[1], "base64url").toString()).email as string;
  const { error } = await db().from("google_connections").upsert({
    id: "drive", email, refresh_token: seal(data.refresh_token), connected_by: who, connected_at: new Date().toISOString(), broken_at: null,
    scopes: String(data.scope ?? ""),
  });
  if (error) throw new Error(error.message);
  return email;
}

/** The working Drive connection, or null when there's none or Google stopped accepting it. */
export async function connection(): Promise<Connection | null> {
  const { data } = await db().from("google_connections").select("email, connected_by, connected_at, broken_at").eq("id", "drive").maybeSingle();
  return data && !data.broken_at ? (data as Connection) : null;
}

/** When the connection stopped working, if it has: shown as a warning on every page until Tom reconnects. */
export async function brokenSince(): Promise<string | null> {
  const { data } = await db().from("google_connections").select("broken_at").eq("id", "drive").maybeSingle();
  return data?.broken_at ?? null;
}

/** Ask Google now whether the connection still works, and record it if not. For the Sources page. */
export async function checkConnection(): Promise<boolean> {
  try {
    await accessToken();
    return true;
  } catch {
    return false;
  }
}

export async function disconnect(): Promise<void> {
  const { data } = await db().from("google_connections").select("refresh_token").eq("id", "drive").maybeSingle();
  if (data) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(unseal(data.refresh_token))}`, { method: "POST", cache: "no-store" }).catch(() => null);
  }
  await db().from("google_connections").delete().eq("id", "drive");
}

async function accessToken(): Promise<string> {
  const { data } = await db().from("google_connections").select("refresh_token, broken_at").eq("id", "drive").maybeSingle();
  if (!data || data.broken_at) throw new DriveDisconnected();
  try {
    return (await tokenCall({ refresh_token: unseal(data.refresh_token), grant_type: "refresh_token" })).access_token;
  } catch (e) {
    // invalid_grant: the sign-in expired or was removed. Remember it, so every page can say so instead of failing.
    if ((e as { code?: string }).code === "invalid_grant") {
      await db().from("google_connections").update({ broken_at: new Date().toISOString() }).eq("id", "drive");
      await logEvent("problem", "Google Drive connection stopped working", (e as Error).message);
      throw new DriveDisconnected();
    }
    throw e;
  }
}

/** A new, empty Google Sheet or Doc in a folder, as the connected account. Returns its ID and link. */
export async function createGoogleFile(folderId: string, name: string, kind: "sheet" | "doc"): Promise<{ id: string; link: string }> {
  const mimeType = kind === "sheet" ? "application/vnd.google-apps.spreadsheet" : "application/vnd.google-apps.document";
  const response = await fetch("https://www.googleapis.com/drive/v3/files?fields=id,webViewLink", {
    method: "POST", cache: "no-store", headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType, parents: [folderId] }),
  });
  if (!response.ok) throw new Error(`Google Drive didn't make the ${kind} (HTTP ${response.status}).`);
  const file = await response.json();
  return { id: file.id, link: file.webViewLink };
}

export async function createFolder(parentId: string, name: string): Promise<string> {
  const response = await fetch("https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST", cache: "no-store", headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: [parentId] }),
  });
  if (!response.ok) throw new Error(`Google Drive didn't make the folder (HTTP ${response.status}).`);
  return (await response.json()).id;
}

const fileUrl = (id: string) => `https://www.googleapis.com/drive/v3/files/${id.replace(/[^\w-]/g, "")}`;

/** Rename a file or folder, as the connected account. */
export async function renameFile(id: string, name: string): Promise<void> {
  const response = await fetch(`${fileUrl(id)}?fields=id`, {
    method: "PATCH", cache: "no-store", headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) throw new Error(`Google Drive didn't rename it (HTTP ${response.status}).`);
}

/** Put a file or folder in the Drive bin, as the connected account. Drive keeps it there for 30 days. */
export async function binFile(id: string): Promise<void> {
  const response = await fetch(`${fileUrl(id)}?fields=id`, {
    method: "PATCH", cache: "no-store", headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ trashed: true }),
  });
  if (!response.ok) throw new Error(`Google Drive didn't bin it (HTTP ${response.status}).`);
}

/** Move a file or folder into another folder, as the connected account. Nothing is copied or deleted. */
export async function moveFile(id: string, toFolder: string): Promise<void> {
  const auth = { Authorization: `Bearer ${await accessToken()}` };
  const now = await fetch(`${fileUrl(id)}?fields=parents`, { headers: auth, cache: "no-store" });
  if (!now.ok) throw new Error(`Google Drive couldn't find the folder (HTTP ${now.status}).`);
  const parents: string[] = (await now.json()).parents ?? [];
  if (parents.includes(toFolder)) return;
  const params = new URLSearchParams({ addParents: toFolder, removeParents: parents.join(","), fields: "id" });
  const response = await fetch(`${fileUrl(id)}?${params}`, { method: "PATCH", cache: "no-store", headers: auth });
  if (!response.ok) throw new Error(`Google Drive didn't move it (HTTP ${response.status}).`);
}

/**
 * Start an upload into a folder. The browser then sends the file straight to the returned address, so big files such
 * as videos never pass through the website. `origin` is the website's address, which Google lets send the file.
 * Without a size or origin (the FlipHTML5 bot's PDFs, whose size isn't known yet), any program holding the address
 * can send the one file, for a week.
 */
export async function startUpload(folderId: string, name: string, type: string, size?: number, origin?: string): Promise<string> {
  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id", {
    method: "POST", cache: "no-store",
    headers: {
      Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": type || "application/octet-stream",
      ...(origin ? { Origin: origin } : {}), ...(size !== undefined ? { "X-Upload-Content-Length": String(size) } : {}),
    },
    body: JSON.stringify({ name, parents: [folderId] }),
  });
  const address = response.headers.get("location");
  if (!response.ok || !address) throw new Error(`Google Drive didn't accept the upload (HTTP ${response.status}).`);
  return address;
}

/**
 * Save HTML as a Google Doc in a folder, as the connected account. With an existing file's ID it updates that Doc
 * instead, unless it has been deleted. Returns the Doc's ID and link.
 */
export async function saveDoc(folderId: string, name: string, html: string, fileId?: string | null): Promise<{ id: string; link: string }> {
  const auth = { Authorization: `Bearer ${await accessToken()}` };
  const fields = "fields=id,webViewLink,trashed";
  if (fileId) {
    const response = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId.replace(/[^\w-]/g, "")}?uploadType=media&${fields}`, {
      method: "PATCH", cache: "no-store", headers: { ...auth, "Content-Type": "text/html; charset=UTF-8" }, body: html,
    });
    const file = response.ok ? await response.json() : null;
    if (file && !file.trashed) return { id: file.id, link: file.webViewLink };
  }
  const boundary = `deal-desk-${randomBytes(8).toString("hex")}`;
  const body = [
    `--${boundary}`, "Content-Type: application/json; charset=UTF-8", "", JSON.stringify({ name, mimeType: GOOGLE_DOC, parents: [folderId] }),
    `--${boundary}`, "Content-Type: text/html; charset=UTF-8", "", html, `--${boundary}--`, "",
  ].join("\r\n");
  const response = await fetch(`https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&${fields}`, {
    method: "POST", cache: "no-store", headers: { ...auth, "Content-Type": `multipart/related; boundary=${boundary}` }, body,
  });
  if (!response.ok) throw new Error(`Google Drive didn't save it (HTTP ${response.status}).`);
  const file = await response.json();
  return { id: file.id, link: file.webViewLink };
}


/** Which permissions Tom's connection has: the old one from before Gmail and Calendar were added has none recorded. */
export async function grantedScopes(): Promise<string> {
  const { data } = await db().from("google_connections").select("scopes, broken_at").eq("id", "drive").maybeSingle();
  return data && !data.broken_at ? String(data.scopes ?? "") : "";
}

/** Whether the connection may send email: true once Tom reconnected Google after Gmail was added to the sign-in. */
export async function canSendMail(): Promise<boolean> {
  const { data } = await db().from("google_connections").select("scopes, broken_at").eq("id", "drive").maybeSingle();
  return Boolean(data && !data.broken_at && String(data.scopes ?? "").includes("gmail.send"));
}

/** Gmail answered no, so nothing was sent. Any other failure while sending may have gone. */
export class GmailRefused extends Error {}
/** The line dropped while the email was going, so it may have gone: never send it again without looking. */
export class MaybeSent extends Error {}
const dropped = (e: unknown): never => { throw new MaybeSent(`The connection dropped while sending: ${(e as Error).message}`); };

/** A file in Drive: its name, type, size and the folders it's in. */
export async function driveFile(id: string): Promise<{ id: string; name: string; type: string; size: number; parents: string[] }> {
  const f = await (await google(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size,parents,trashed&supportsAllDrives=true`)).json();
  if (f.trashed) throw new Error("That file is in Drive's bin.");
  return { id: f.id, name: f.name ?? "", type: f.mimeType ?? "application/octet-stream", size: Number(f.size ?? 0), parents: f.parents ?? [] };
}

export async function driveBytes(id: string): Promise<Buffer> {
  return Buffer.from(await (await google(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`)).arrayBuffer());
}

/**
 * Sends an email from the connected Gmail, as a reply in its thread when there is one (same subject with one "Re:",
 * and the headers that keep it in the thread), with files attached if given. Returns Gmail's ids.
 */
export async function sendMail(d: { to: string[]; subject: string; body: string; threadId?: string | null; files?: EmailFile[] }): Promise<{ id: string; threadId: string }> {
  const auth = { Authorization: `Bearer ${await accessToken()}` };
  let subject = d.subject;
  let inReplyTo: string | undefined;
  let references: string | undefined;
  if (d.threadId) {
    const thread = await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${d.threadId}?format=metadata&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References`, { headers: auth, cache: "no-store" })).json();
    const real = ((thread.messages ?? []) as { labelIds?: string[]; payload?: { headers?: { name: string; value: string }[] } }[]).filter((m) => !(m.labelIds ?? []).includes("DRAFT"));
    const last = real.at(-1);
    if (last) {
      const h = Object.fromEntries((last.payload?.headers ?? []).map((x) => [x.name.toLowerCase(), x.value]));
      subject = `Re: ${String(h.subject ?? d.subject).replace(/^(\s*re\s*:\s*)+/i, "").trim()}`;
      inReplyTo = h["message-id"];
      references = h.references;
    }
  }
  const raw = rawEmail({ to: d.to, subject, body: d.body, inReplyTo, references, files: d.files });
  const thread = inReplyTo && d.threadId ? { threadId: d.threadId } : {};
  let response: Response;
  if (d.files?.length) {
    // Big emails go through Gmail's upload address, which takes up to 35 MB.
    const edge = `send-${randomBytes(12).toString("hex")}`;
    response = await fetch("https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart", {
      method: "POST", cache: "no-store", headers: { ...auth, "Content-Type": `multipart/related; boundary=${edge}` },
      body: `--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(thread)}\r\n--${edge}\r\nContent-Type: message/rfc822\r\n\r\n${raw}\r\n--${edge}--`,
    }).catch(dropped);
  } else {
    response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST", cache: "no-store", headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: Buffer.from(raw).toString("base64url"), ...thread }),
    }).catch(dropped);
  }
  if (!response.ok) {
    const why = await response.json().then((j) => j?.error?.message as string | undefined).catch(() => undefined);
    const words = `Gmail said no: ${why ?? response.status}`;
    throw response.status < 500 ? new GmailRefused(words) : new MaybeSent(words);
  }
  const data = await response.json().catch(dropped);
  return { id: data.id, threadId: data.threadId };
}


/* The inbox agent's Google calls, as Tom (lib/inbox-agent.ts). */

async function google(url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, { cache: "no-store", ...init, headers: { Authorization: `Bearer ${await accessToken()}`, ...(init.headers ?? {}) } });
  if (!response.ok) {
    const why = await response.json().then((j) => j?.error?.message as string | undefined).catch(() => undefined);
    throw new Error(`Google said ${response.status}${why ? ` (${why.slice(0, 160)})` : ""} to ${url.split("?")[0].split("/").slice(-2).join("/")}`);
  }
  return response;
}

/** The names of the files already in a Drive folder. */
export async function namesIn(folderId: string): Promise<Set<string>> {
  const q = encodeURIComponent(`'${folderId.replace(/[^\w-]/g, "")}' in parents and trashed = false`);
  const data = await (await google(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(name)&pageSize=1000`)).json();
  return new Set(((data.files ?? []) as { name: string }[]).map((f) => f.name));
}

export type MailFile = { name: string; type: string; size: number; attachmentId: string };

/** The files attached to one email. */
export async function mailFiles(messageId: string): Promise<MailFile[]> {
  const m = await (await google(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`)).json();
  const out: MailFile[] = [];
  const walk = (part: { filename?: string; mimeType?: string; body?: { attachmentId?: string; size?: number }; parts?: unknown[] }) => {
    if (part.filename && part.body?.attachmentId) {
      out.push({ name: part.filename, type: part.mimeType ?? "application/octet-stream", size: part.body.size ?? 0, attachmentId: part.body.attachmentId });
    }
    for (const p of (part.parts ?? []) as typeof part[]) walk(p);
  };
  walk(m.payload ?? {});
  return out;
}

/** Copy one email attachment into a Drive folder. */
export async function saveMailFile(messageId: string, file: MailFile, folderId: string): Promise<void> {
  const a = await (await google(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(file.attachmentId)}`)).json();
  const bytes = Buffer.from(String(a.data ?? ""), "base64url");
  const boundary = `dealdesk${Date.now()}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: file.name, parents: [folderId] })}\r\n`
      + `--${boundary}\r\nContent-Type: ${file.type}\r\n\r\n`),
    bytes, Buffer.from(`\r\n--${boundary}--`),
  ]);
  await google("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body,
  });
}

const labels = new Map<string, string>();

/** The id of a Gmail label, made if it isn't there yet. */
export async function labelId(name: string): Promise<string> {
  if (labels.has(name)) return labels.get(name)!;
  const all = await (await google("https://gmail.googleapis.com/gmail/v1/users/me/labels")).json();
  for (const l of (all.labels ?? []) as { id: string; name: string }[]) labels.set(l.name, l.id);
  if (!labels.has(name)) {
    const made = await (await google("https://gmail.googleapis.com/gmail/v1/users/me/labels", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, labelListVisibility: "labelShow", messageListVisibility: "show" }),
    })).json();
    labels.set(name, made.id);
  }
  return labels.get(name)!;
}

/** Add and take away labels on a whole thread. Taking away INBOX moves it out of the inbox (it comes back on a new email). */
export async function labelThread(threadId: string, add: string[], remove: string[] = []): Promise<void> {
  await google(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}/modify`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove }),
  });
}

/** Whether a thread is in the inbox, and its newest email's id. */
export async function threadState(threadId: string): Promise<{ inInbox: boolean; lastId: string | null }> {
  const t = await (await google(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=minimal`)).json();
  const msgs = ((t.messages ?? []) as { id: string; labelIds?: string[] }[]).filter((x) => !(x.labelIds ?? []).includes("DRAFT"));
  return { inInbox: msgs.some((x) => (x.labelIds ?? []).includes("INBOX")), lastId: msgs.at(-1)?.id ?? null };
}

export type FullMail = { from: string; to: string; cc: string; date: string; subject: string; text: string; threadId: string | null; files: string[] };

/**
 * One email as Gmail has it, whole (with the quoted earlier replies), as plain text: the desk never shows a broker's
 * HTML as it is. Text part first; an HTML-only email is turned into text.
 */
export async function mailWhole(messageId: string): Promise<FullMail> {
  const m = await (await google(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`)).json();
  type Part = { mimeType?: string; filename?: string; body?: { data?: string }; parts?: Part[]; headers?: { name: string; value: string }[] };
  const parts: Part[] = [];
  const walk = (p: Part) => { parts.push(p); (p.parts ?? []).forEach(walk); };
  walk(m.payload ?? {});
  const header = (n: string) => ((m.payload?.headers ?? []) as { name: string; value: string }[]).find((h) => h.name.toLowerCase() === n)?.value ?? "";
  const decode = (p?: Part) => (p?.body?.data ? Buffer.from(p.body.data, "base64url").toString("utf8") : "");
  const plain = decode(parts.find((p) => p.mimeType === "text/plain" && !p.filename && p.body?.data));
  const html = decode(parts.find((p) => p.mimeType === "text/html" && !p.filename && p.body?.data));
  return {
    from: header("from"), to: header("to"), cc: header("cc"), date: header("date"), subject: header("subject"),
    text: plain.trim() ? plain : htmlToText(html), threadId: m.threadId ?? null,
    files: parts.filter((p) => p.filename).map((p) => p.filename as string),
  };
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li|h\d|blockquote)>/gi, "\n").replace(/<li[^>]*>/gi, "• ")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
      const words = label.replace(/<[^>]+>/g, "").trim();
      return words && words !== href ? `${words} (${href})` : href;
    })
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;|&#34;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export type CalendarEvent = { day: string; time?: string; end?: string;
  /** For an event of whole days: the day after its last one, as Google gives it. */
  last?: string; title: string; link: string };

/** Tom's calendar for the days ahead (his primary calendar), in Perth time. */
export async function calendarEvents(fromDay: string, days: number): Promise<CalendarEvent[]> {
  const start = new Date(`${fromDay}T00:00:00+08:00`);
  const end = new Date(start.getTime() + days * 86_400_000);
  const q = new URLSearchParams({ timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "250" });
  const data = await (await google(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`)).json();
  type Ev = { summary?: string; status?: string; htmlLink?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } };
  const clock = (t: Date) => t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Australia/Perth" });
  const perth = (t: Date) => t.toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });
  return ((data.items ?? []) as Ev[]).filter((e) => e.status !== "cancelled" && (e.start?.dateTime || e.start?.date)).map((e) => {
    const at = e.start?.dateTime ? new Date(e.start.dateTime) : null, until = e.end?.dateTime ? new Date(e.end.dateTime) : null;
    return {
      day: at ? perth(at) : String(e.start?.date),
      time: at ? clock(at) : undefined, end: at && until ? (perth(until) === perth(at) ? clock(until) : "23:59") : undefined,
      last: !at && e.end?.date ? e.end.date : undefined,
      title: e.summary || "(no title)", link: e.htmlLink ?? "https://calendar.google.com/",
    };
  });
}

/**
 * A meeting Tom agreed to, in his calendar (the agent asked first: he pressed "Add it to my calendar"). One hour from
 * its time, or the whole day when no time is known. Nothing is added when his calendar already has an event that day
 * at that time or naming the deal: then that event's link comes back.
 */
export async function addCalendarEvent(m: { day: string; time?: string | null; title: string; deal: string; details?: string }):
  Promise<{ link: string; existed: boolean }> {
  const events = await calendarEvents(m.day, 1);
  const words = m.deal.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  const same = events.find((e) => e.day === m.day && ((m.time && e.time === m.time) || words.some((w) => e.title.toLowerCase().includes(w))));
  if (same) return { link: same.link, existed: true };
  const start = m.time ? { dateTime: `${m.day}T${m.time}:00+08:00`, timeZone: "Australia/Perth" } : { date: m.day };
  const end = m.time
    ? { dateTime: new Date(Date.parse(`${m.day}T${m.time}:00+08:00`) + 3600_000).toISOString(), timeZone: "Australia/Perth" }
    : { date: new Date(Date.parse(`${m.day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) };
  const made = await (await google("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ summary: m.title, description: m.details ?? "", start, end }),
  })).json();
  return { link: made.htmlLink ?? "https://calendar.google.com/", existed: false };
}
