"use server";

import { headers } from "next/headers";
import { afterAgentDone } from "./actions";
import { requireUser } from "./auth";
import { db, link, nameOf } from "./db";
import { compose } from "./drafts";
import { acquisitionsId, forgetFolders } from "./drive";
import { canSendMail, createFolder, DriveDisconnected, driveFile, driveBytes, GmailRefused, sendMail, startUpload } from "./google";
import { logEvent } from "./log";
import { goesTo, MAX_BYTES, signedFile, SIGNED_NDA } from "./nda";
import { tomsSignature, withSignature } from "./signature";
import { logTodo } from "./todo-log";

/*
 * Tom drops the signed NDA on its task and the desk does the rest (28 Dec): the file goes in the deal's Drive folder,
 * the email is written on the broker's own thread with the file attached, and it goes from Tom's Gmail after a short
 * countdown he can stop. The website sends it itself: the email copier can't attach files, so this email is never queued.
 */

type Task = { id: number; title: string; status: string; created_at: string; payload: { kind?: string; gmail_id?: string; thread_id?: string } & Record<string, unknown> };
type Attached = { file_id: string; name: string; type: string; action: number };

async function openTask(business: string, action: number): Promise<Task | null> {
  const { data } = await db().from("actions").select("id, title, status, created_at, payload").eq("id", action).eq("business_id", business).maybeSingle();
  return data?.status === "open" && data.payload?.kind === "nda" ? (data as Task) : null;
}

const GONE = "This task is already done, so nothing was sent. Refresh the page.";

/** Step 1: checks the file and says where the browser sends it. Makes the deal's Drive folder if it has none. */
export async function beginSigned(business: string, action: number, fileName: string, size: number): Promise<{ address?: string; type?: string; problem?: string }> {
  const who = await requireUser();
  if (!(await openTask(business, action))) return { problem: GONE };
  const [{ data: b }, { data: t }] = await Promise.all([
    db().from("businesses").select("name").eq("id", business).maybeSingle(),
    db().from("tracking").select("display_name, drive_folder_id").eq("business_id", business).maybeSingle(),
  ]);
  if (!b || !t) return { problem: "This business isn't in the pipeline any more." };
  const deal = nameOf(b, t);
  const file = signedFile(deal, fileName, size);
  if ("problem" in file) return file;
  try {
    let folder = t.drive_folder_id as string | null;
    if (!folder) {
      const root = await acquisitionsId();
      if (!root) return { problem: "The desk can't see the Acquisitions folder in Drive. Check it on the Sources page." };
      folder = await createFolder(root, deal.replace(/[\\/]+/g, "-").slice(0, 100).trim());
      forgetFolders();
      const { error } = await db().from("tracking").update({ drive_folder_id: folder }).eq("business_id", business);
      if (error) throw new Error(error.message);
    }
    const host = (await headers()).get("host") ?? "";
    return { type: file.type, address: await startUpload(folder, file.name, file.type, size, `${host.startsWith("localhost") ? "http" : "https"}://${host}`) };
  } catch (e) {
    await logEvent("problem", "Couldn't save the signed NDA", e instanceof Error ? e.message : String(e), who, link(business));
    return { problem: e instanceof DriveDisconnected ? e.message : "Google Drive didn't take the file. Try again in a minute." };
  }
}

/** Step 2: the file is in Drive. Writes the email with it attached. Nothing goes yet. */
export async function readySigned(business: string, action: number, fileId: string): Promise<{ draft?: number; to?: string; file?: string; problem?: string }> {
  const who = await requireUser();
  const task = await openTask(business, action);
  if (!task) return { problem: GONE };
  try {
    const { data: t } = await db().from("tracking").select("drive_folder_id").eq("business_id", business).maybeSingle();
    const file = await driveFile(String(fileId));
    // Only the file he just dropped: in this deal's folder, under the name the desk gave it.
    if (!t?.drive_folder_id || !file.parents.includes(t.drive_folder_id) || !file.name.startsWith("Signed NDA - ") || file.size > MAX_BYTES) {
      return { problem: "I couldn't find that file in the deal's Drive folder. Drop it again." };
    }
    const c = await compose(business, SIGNED_NDA);
    const { data: mail } = task.payload.gmail_id
      ? await db().from("mail").select("sender, subject, thread_id, incoming").eq("gmail_id", task.payload.gmail_id).maybeSingle() : { data: null };
    const sender = mail?.incoming ? /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/.exec(mail.sender ?? "")?.[0].toLowerCase() ?? null : null;
    const to = goesTo(sender, c.to);
    // A second drop replaces the first one's email.
    await db().from("drafts").update({ status: "cancelled" }).eq("business_id", business).eq("template", SIGNED_NDA).eq("status", "proposed");
    const { data: d, error } = await db().from("drafts").insert({ business_id: business, template: SIGNED_NDA, recipients: to, subject: c.subject, body: c.body,
      thread_id: task.payload.thread_id ?? mail?.thread_id ?? c.thread_id, made_by: who, status: "proposed", question: "Send the signed NDA back?" }).select("id").single();
    if (error) throw new Error(error.message);
    const attached: Attached = { file_id: file.id, name: file.name, type: file.type, action };
    const { error: rowError } = await db().from("actions").insert({ business_id: business, key: `attach:${d.id}`, kind: "file", title: `Goes with the email: ${file.name}`,
      payload: attached, proposed_by: "Deal desk", status: "done", decided_by: who, decided_at: new Date().toISOString() });
    if (rowError) {
      await db().from("drafts").update({ status: "cancelled" }).eq("id", d.id); // never an email that says "attached" with nothing on it
      throw new Error(rowError.message);
    }
    await db().from("activity").insert({ business_id: business, who, text: `Added ${file.name} to the Drive folder` });
    return { draft: d.id as number, to: to.join(", "), file: file.name };
  } catch (e) {
    await logEvent("problem", "Couldn't get the signed NDA's email ready", e instanceof Error ? e.message : String(e), who, link(business));
    return { problem: e instanceof DriveDisconnected ? e.message : "The file is in the Drive folder, but I couldn't get the email ready. Drop it again in a minute." };
  }
}

/** Step 3: sends it from Tom's Gmail with the file attached, then the NDA task is done and the deal is at NDA signed. */
export async function sendSigned(draftId: number): Promise<{ ok: boolean; problem?: string }> {
  const who = await requireUser();
  const { data: d } = await db().from("drafts").select("id, business_id, recipients, subject, body, thread_id, status").eq("id", draftId).eq("template", SIGNED_NDA).maybeSingle();
  if (!d || d.status !== "proposed") return { ok: false, problem: "That email has already gone, or was dropped." };
  if (!d.recipients?.length) return { ok: false, problem: "I don't have the broker's email for this deal yet." };
  const id = d.business_id as string;
  const { data: row } = await db().from("actions").select("payload").eq("business_id", id).eq("key", `attach:${d.id}`).maybeSingle();
  const file = row?.payload as Attached | undefined;
  if (!file?.file_id) return { ok: false, problem: "The signed file isn't with this email. Drop it on the task again." };
  const fail = async (what: string, e: unknown) => {
    await logEvent("problem", "The signed NDA didn't go", e instanceof Error ? e.message : String(e), who, link(id));
    return { ok: false, problem: what };
  };
  let data: Buffer;
  try {
    if (!(await canSendMail())) return { ok: false, problem: "The desk can't send from your Gmail right now. Reconnect Google on the Sources page, then press Send now." };
    data = await driveBytes(file.file_id);
  } catch (e) {
    return fail("I couldn't get the file from Google Drive. Nothing was sent. Try again in a minute.", e);
  }
  // Claimed first, so two taps or two open pages can only send it once.
  const { data: mine } = await db().from("drafts").update({ status: "sending", claimed_at: new Date().toISOString() }).eq("id", d.id).eq("status", "proposed").select("id");
  if (!mine?.length) return { ok: false, problem: "That email is already on its way." };
  let sent: { id: string; threadId: string };
  try {
    sent = await sendMail({ to: d.recipients, subject: d.subject, body: withSignature(d.body ?? "", await tomsSignature().catch(() => null)), threadId: d.thread_id,
      files: [{ name: file.name, type: file.type, data }] });
  } catch (e) {
    if (e instanceof GmailRefused) {
      await db().from("drafts").update({ status: "proposed", claimed_at: null }).eq("id", d.id);
      return fail("Gmail didn't take it, so nothing was sent. Try again in a minute.", e);
    }
    // The line dropped halfway: it may have gone, so it's never sent again by itself.
    await db().from("drafts").update({ status: "cancelled", error: "The connection dropped while sending" }).eq("id", d.id);
    await db().from("actions").upsert({ business_id: id, key: `unsure:${d.id}`, kind: "ask", status: "open", proposed_by: "Deal desk", payload: {},
      title: `Did the signed NDA go to ${d.recipients.join(", ")}? Look in Gmail's Sent folder`,
      detail: "The connection dropped while it was sending. If it isn't there, drop the file again on the NDA task. If it is, tick both tasks done." }, { onConflict: "business_id,key" });
    return fail("The connection dropped while sending. Look in Gmail's Sent folder: if it isn't there, drop the file again.", e);
  }
  // It has gone. Anything that fails from here is logged, and never says it wasn't sent.
  try {
    const now = new Date().toISOString();
    await db().from("drafts").update({ status: "sent", sent_at: now, outcome: "as_is", similarity: 1, gmail_message_id: sent.id, thread_id: d.thread_id ?? sent.threadId }).eq("id", d.id);
    await db().from("activity").insert({ business_id: id, who, text: `Sent the signed NDA to ${d.recipients.join(", ")}`.slice(0, 300) });
    const { data: task } = await db().from("actions").select("id, title, created_at, payload").eq("id", file.action).eq("business_id", id).maybeSingle();
    if (task) {
      // followed: this email already asks for the documents, so the reply writer doesn't write a second one.
      await db().from("actions").update({ status: "done", decided_by: who, decided_at: now, payload: { ...task.payload, followed: true, signed: { file_id: file.file_id, name: file.name, draft: d.id } } }).eq("id", task.id);
      await db().from("enquiries").update({ status: "NDA returned", detail: "Tom signed it and the desk sent it back.", updated_at: now }).eq("business_id", id).in("status", ["Sent", "Replied", "NDA to sign"]);
      await logTodo({ by: who, business_id: id, item_key: `ask:${task.id}`, item_kind: "ask", agent_kind: "nda", event: "done", title: task.title, since: task.created_at, detail: { signed_file: true } });
      await afterAgentDone(id, task.id);
    }
  } catch (e) {
    await logEvent("error", "The signed NDA went, but the deal wasn't updated", e instanceof Error ? e.message : String(e), who, link(id));
  }
  return { ok: true };
}
