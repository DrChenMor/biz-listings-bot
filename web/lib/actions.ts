"use server";

import { revalidatePath } from "next/cache";
import { tidyPhone } from "./phone";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { endSession, passwordIsRight, requireUser, startSession } from "./auth";
import { BY_HAND, db, link, nameOf, NEXT_STAGE, PASSED, STAGES, today } from "./db";
import { MARKS } from "./marks";
import { acquisitionsId, businessFolders, folderName, forgetFolders, passedId } from "./drive";
import { addCalendarEvent, binFile, connection, createFolder, createGoogleFile, disconnect, DriveDisconnected, moveFile, renameFile, saveDoc, startUpload } from "./google";
import { isKind, SHEETS, worksheetHtml } from "./worksheets";
import { logEvent } from "./log";
import { ensureFolder, readSoon } from "./deal-folder";
import { queueFlipbook } from "./flipbook-queue";
import { startFlipbookBot, startWorkflow, wakeAgentsNow } from "./github";
import { logTodo } from "./todo-log";
import { sendApproved } from "./send-now";
import { BUYER_FIELDS } from "./buyer-fields";
import { buttonTemplate, compose, freshTimes, queueDraft } from "./drafts";
import { staleTimes } from "./meeting-times";
import { buttonFor } from "./steps";
import { saysPass } from "./passing";
import { dayProblem, shortDay } from "./schedule";
import { SIGNED_NDA } from "./nda";
import { KEEPING } from "./said-pass";
import { sendable } from "./pass-report";
import { PAGES, addAsk, parseAsks } from "./desk-asks";
import { DEFAULT_TEMPLATES, tidyPlaceholders, unknownPlaceholders } from "./templates";

export async function signIn(form: FormData): Promise<void> {
  const name = String(form.get("name") || "");
  if (!["Chen", "Tom"].includes(name) || !passwordIsRight(String(form.get("password") || ""))) {
    await logEvent("sign-in", "Wrong password", null, name || null);
    await new Promise((resolve) => setTimeout(resolve, 800));
    redirect("/login?wrong=1");
  }
  await startSession(name);
  await logEvent("sign-in", "Signed in", null, name);
  redirect("/");
}

export async function signOut(): Promise<void> {
  await endSession();
  redirect("/login");
}

async function note(id: string, who: string, text: string): Promise<void> {
  const { error } = await db().from("activity").insert({ business_id: id, who, text });
  if (error) throw new Error(error.message);
}

async function saveTracking(id: string, change: Record<string, unknown>): Promise<void> {
  const { error } = await db().from("tracking").upsert({ business_id: id, ...change, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** A stage change, which also records the day a business was first approached. */
async function moveTo(id: string, stage: string, who: string, extra: Record<string, unknown> = {}): Promise<void> {
  if (![...STAGES, PASSED].includes(stage)) throw new Error("Unknown stage");
  const { data } = await db().from("tracking").select("approached_on").eq("business_id", id).maybeSingle();
  const change: Record<string, unknown> = { stage, owner: who, ...extra };
  // The first move to Approached or later records the day. A blank date box sent with the move must not wipe it.
  if (!data?.approached_on && !extra.approached_on && STAGES.indexOf(stage) >= STAGES.indexOf("Approached")) change.approached_on = today();
  else if (!extra.approached_on && data?.approached_on) delete change.approached_on;
  await saveTracking(id, change);
  await note(id, who, `Moved to ${stage}`);
  await wakeAgentsNow(who, link(id)).catch(() => {});
}

/** Without this, a second save in a row goes back to the same address and the browser shows the page from before it. */
const fresh = () => revalidatePath("/", "layout");

/** Where a form came from, so a button on the Pipeline keeps the view that was open. Only pages on this site. */
/** The address to return to after a save, marked so the page shows Saved ✓ (kept before any #part). */
function saved(url: string): string {
  fresh();
  const [path, hash] = url.split("#");
  return `${path}${path.includes("?") ? "&" : "?"}saved=1${hash ? `#${hash}` : ""}`;
}

/** The address to return to after Tom passes: a cheer, and the email to the broker open to send when there is one. */
function passedTo(url: string, compose: number | null): string {
  fresh();
  const [path, hash] = url.split("#");
  return `${path}${path.includes("?") ? "&" : "?"}cheer=${compose ? `pass&compose=${compose}` : "passed"}${hash ? `#${hash}` : ""}`;
}

function back(form: FormData, otherwise: string): string {
  fresh();
  const to = String(form.get("back") || "");
  return to.startsWith("/") && !to.startsWith("//") ? to : otherwise;
}

/** A name fit for a Drive folder. */
const folderSafe = (name: string) => name.replace(/[\\/]+/g, "-").slice(0, 100).trim();

export async function setStage(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  await moveTo(id, String(form.get("stage")), who);
  redirect(back(form, link(id)));
}

export async function moveOn(form: FormData): Promise<void> {
  const who = await requireUser();
  const next = NEXT_STAGE[String(form.get("stage"))];
  if (next) await moveTo(String(form.get("id")), next, who);
  redirect(back(form, "/pipeline"));
}

export async function followedUp(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  await saveTracking(id, { followed_up_on: today() });
  await note(id, who, "Followed up");
  redirect(back(form, link(id)));
}

/** "$250k", "1.2m" or "250,000" as a number; blank as nothing. */
function amount(value: FormDataEntryValue | null): number | null {
  const text = String(value ?? "").replace(/[$,\s]/g, "").replace(/k$/i, "e3").replace(/m$/i, "e6");
  const number = text ? Number(text) : NaN;
  return Number.isFinite(number) ? number : null;
}

function words(value: FormDataEntryValue | null): string | null {
  return String(value ?? "").trim() || null;
}

const OVERVIEW_LABELS: Record<string, string> = {
  display_name: "name", location: "location", product: "product / service", selling_reason: "selling reason",
  turnover: "annual turnover", expenses: "annual expenses", profit: "EBITDA / profit", asking_price: "asking price",
  under_management: "under management", approached_on: "approached on", followed_up_on: "last follow-up",
};

/**
 * Save the business's overview, stage or dates. Only the fields the form sends are changed, so the Overview, the
 * Stage box and the pipeline card's Edit form can each send their own part.
 */
export async function saveDealCard(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const [{ data }, { data: business }] = await Promise.all([
    db().from("tracking").select("*").eq("business_id", id).maybeSingle(),
    db().from("businesses").select("name").eq("id", id).maybeSingle(),
  ]);
  const card: Record<string, unknown> = {};
  let displayName: string | null = data?.display_name ?? null;
  if (form.has("display_name")) {
    const typed = words(form.get("display_name"));
    displayName = typed && typed !== business?.name ? typed.slice(0, 120) : null;
    card.display_name = displayName;
  }
  for (const key of ["location", "product", "selling_reason", "under_management"]) {
    if (form.has(key)) card[key] = words(form.get(key));
  }
  // An empty date box keeps the date there is: dates are only ever set or changed, never wiped by a blank box.
  for (const key of ["approached_on", "followed_up_on"]) {
    if (words(form.get(key))) card[key] = words(form.get(key));
  }
  for (const key of ["asking_price", "turnover", "expenses", "profit"]) {
    if (form.has(key)) card[key] = amount(form.get(key));
  }
  const changed = Object.keys(card).filter((key) => key !== "display_name" && String(card[key] ?? "") !== String(data?.[key] ?? ""));
  const stage = form.has("stage") ? String(form.get("stage")) : data?.stage ?? "Shortlist";
  if (data?.stage !== stage) await moveTo(id, stage, who, card);
  else await saveTracking(id, { ...card, owner: who });
  if (changed.length) await note(id, who, `Updated ${changed.map((key) => OVERVIEW_LABELS[key] ?? key).join(", ")}`);
  if (form.has("display_name") && (data?.display_name ?? null) !== displayName) {
    const shown = displayName ?? business?.name ?? id;
    await note(id, who, `Renamed to ${shown}`);
    // Keep the Drive folder's name in step, when Tom's Google Drive is connected. The website still saves if Drive says no.
    if (data?.drive_folder_id && displayName && (await connection())) {
      try {
        await renameFile(data.drive_folder_id, folderSafe(displayName));
        await note(id, who, `Renamed the Drive folder to ${folderSafe(displayName)}`);
      } catch {
        await note(id, who, "Couldn't rename the Drive folder. Rename it in Drive by hand.");
      }
    }
  }
  redirect(saved(back(form, link(id))));
}

export async function addBusiness(form: FormData): Promise<void> {
  const who = await requireUser();
  const name = words(form.get("name"));
  if (!name) redirect("/pipeline");
  const id = `manual:${randomUUID().slice(0, 8)}`;
  const location = words(form.get("location"));
  const { error } = await db().from("businesses").insert({
    id, kind: "sale", site: BY_HAND, status: "Available", name, suburb: location, route: "Direct", url: words(form.get("url")),
    search_text: `${name} ${location ?? ""}`.toLowerCase(),
  });
  if (error) throw new Error(error.message);
  await moveTo(id, String(form.get("stage") || "Approached"), who, { location });
  redirect(link(id));
}

const folderId = (value: FormDataEntryValue | null) => String(value ?? "").replace(/[^\w-]/g, "") || null;

export async function linkFolder(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const folder = folderId(form.get("folder"));
  // Tom names his folders after the real business, so a linked folder gives the business its name, unless one is set.
  const name = folder ? words(form.get("folder_name")) ?? (await folderName(folder).catch(() => null)) : null;
  const { data: tracked } = await db().from("tracking").select("display_name").eq("business_id", id).maybeSingle();
  const { data: business } = await db().from("businesses").select("name").eq("id", id).maybeSingle();
  const naming = name && !tracked?.display_name && name !== business?.name ? { display_name: name.slice(0, 120) } : {};
  await saveTracking(id, { drive_folder_id: folder, ...naming });
  await note(id, who, folder ? `Linked the Drive folder ${name ?? ""}`.trim() : "Unlinked the Drive folder");
  redirect(back(form, link(id)));
}

/** A Drive folder whose business isn't in the pipeline yet becomes a business added by hand. */
export async function addFromFolder(form: FormData): Promise<void> {
  const who = await requireUser();
  const folder = folderId(form.get("folder"));
  const name = words(form.get("folder_name"));
  if (!folder || !name) redirect("/pipeline");
  const id = `manual:${randomUUID().slice(0, 8)}`;
  const { error } = await db().from("businesses").insert({ id, kind: "sale", site: BY_HAND, status: "Available", name, route: "Direct", search_text: name.toLowerCase() });
  if (error) throw new Error(error.message);
  await moveTo(id, String(form.get("stage") || "Documents in"), who, { drive_folder_id: folder });
  redirect("/pipeline");
}

/** Make the business's folder in Acquisitions, as Tom, and link it. */
export async function createDriveFolder(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const { data: business } = await db().from("businesses").select("name").eq("id", id).maybeSingle();
  const root = await acquisitionsId();
  if (!business || !root) throw new Error("The Acquisitions folder isn't shared with the website.");
  const typed = words(form.get("name"));
  const name = folderSafe(typed ?? business.name) || folderSafe(business.name);
  let folder: string;
  try {
    folder = await createFolder(root, name);
    forgetFolders();
  } catch (e) {
    await logEvent("problem", "Couldn't make a Drive folder", e instanceof Error ? e.message : String(e), who, link(id));
    redirect(`${link(id)}?drive=${e instanceof DriveDisconnected ? "disconnected" : "failed"}`);
  }
  await saveTracking(id, { drive_folder_id: folder, ...(typed && typed !== business.name ? { display_name: typed.slice(0, 120) } : {}) });
  await note(id, who, `Made the Drive folder ${name}`);
  redirect(link(id));
}

/**
 * Where the browser should send a file for the business's folder. No folder yet: it's made now, and a business that isn't
 * in the pipeline goes on the Shortlist (that alone never writes to anyone). Problems come back as words to show, because
 * the website hides a server error's message from the browser.
 */
export async function beginUpload(id: string, name: string, type: string, size: number): Promise<{ address?: string; problem?: string }> {
  const who = await requireUser();
  if (!size) return { problem: "That's empty, or a folder. Drop the files themselves." };
  if (!(await connection())) return { problem: "Google Drive isn't connected. Connect it on Sources." };
  const { data: tracked } = await db().from("tracking").select("drive_folder_id").eq("business_id", id).maybeSingle();
  if (!tracked) {
    const { data: b } = await db().from("businesses").select("id").eq("id", id).maybeSingle();
    if (!b) return { problem: "That business isn't on the desk." };
    await saveTracking(id, { stage: "Shortlist", owner: who });
    await note(id, who, "Moved to Shortlist (a file was added)");
  }
  const folder = tracked?.drive_folder_id ?? await ensureFolder(id, who);
  if (!folder) return { problem: "Google Drive didn't make its folder. Try again in a minute." };
  const host = (await headers()).get("host") ?? "";
  const origin = `${/^(localhost|127\.0\.0\.1)/.test(host) ? "http" : "https"}://${host}`;
  try {
    return { address: await startUpload(folder, name.replace(/[\\/]+/g, "-").slice(0, 200), type, size, origin) };
  } catch (e) {
    await logEvent("problem", `Couldn't upload ${name}`, e instanceof Error ? e.message : String(e), who, link(id));
    return { problem: e instanceof DriveDisconnected ? e.message : "Google Drive didn't take the file. Try again in a minute." };
  }
}

/** From here on the document reader reads new files by itself (AUTO_STAGES in bizbot/documents.py). */
const READS_FILES = ["Documents in", "First meet", "Deal analysis", "Deal bundle", "Pitch / offer"];

/** The files are in Drive: note it in the history, and have them read now instead of at the next half hour. */
export async function uploaded(id: string, names: string[]): Promise<{ reading: boolean }> {
  const who = await requireUser();
  const files = (Array.isArray(names) ? names : []).filter((n) => typeof n === "string" && n).slice(0, 30).map((n) => n.slice(0, 120));
  if (!files.length) return { reading: false };
  await note(id, who, `Added ${files.join(", ")} to the Drive folder`);
  const { data: t } = await db().from("tracking").select("stage, archived_at").eq("business_id", id).maybeSingle();
  const reading = Boolean(t && !t.archived_at && READS_FILES.includes(t.stage));
  if (reading) await readSoon(id, who);
  return { reading };
}

/**
 * A FlipHTML5 report as a PDF in the business's Drive folder. Checks the link, starts the upload into the folder as
 * Tom, and queues it for the bot on GitHub, which makes the PDF from the book's pages and sends it there.
 */
export async function saveFlipbook(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const result = await queueFlipbook(id, String(form.get("link") || "").trim(), who);
  redirect(`${link(id)}?flipbook=${result}#flipbook`);
}

export async function disconnectDrive(): Promise<void> {
  await requireUser();
  await disconnect();
  redirect("/sources?drive=disconnected");
}

/** Save a worksheet as a Google Doc in the business's Drive folder, updating the Doc saved before if there is one. */
export async function saveWorksheetToDrive(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const kind = String(form.get("kind"));
  if (!isKind(kind)) throw new Error("Unknown worksheet");
  const page = `${link(id)}/sheet/${kind}`;
  const [{ data: business }, { data: tracked }, { data: sheet }] = await Promise.all([
    db().from("businesses").select("name").eq("id", id).maybeSingle(),
    db().from("tracking").select("drive_folder_id, display_name").eq("business_id", id).maybeSingle(),
    db().from("worksheets").select("data, drive_file_id").eq("business_id", id).eq("kind", kind).maybeSingle(),
  ]);
  if (!tracked?.drive_folder_id) redirect(`${page}?drive=no-folder`);
  if (!sheet) redirect(`${page}?drive=empty`);
  if (!(await connection())) redirect(`${page}?drive=not-connected`);
  const shown = business ? nameOf(business, tracked) : id;
  const title = `${SHEETS[kind].title} - ${shown}`;
  let saved: { id: string; link: string };
  try {
    saved = await saveDoc(tracked.drive_folder_id, title, worksheetHtml(kind, shown, sheet.data), sheet.drive_file_id);
  } catch {
    redirect(`${page}?drive=failed`);
  }
  await db().from("worksheets").update({ drive_file_id: saved.id }).eq("business_id", id).eq("kind", kind);
  await note(id, who, `Saved the ${SHEETS[kind].title} to Drive`);
  redirect(`${page}?drive=saved&doc=${encodeURIComponent(saved.link)}`);
}

export async function saveWorksheet(id: string, kind: string, data: Record<string, string>): Promise<string> {
  const who = await requireUser();
  if (!["review", "analysis", "bundle"].includes(kind)) throw new Error("Unknown worksheet");
  const kept = Object.fromEntries(Object.entries(data).filter(([key, value]) => key.length < 80 && typeof value === "string").map(([k, v]) => [k, v.slice(0, 5000)]));
  const at = new Date().toISOString();
  const { error } = await db().from("worksheets").upsert({ business_id: id, kind, data: kept, updated_by: who, updated_at: at });
  if (error) throw new Error(error.message);
  return at;
}

export async function queueEnquiry(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const enquiries = db().from("enquiries");
  const { error } = await enquiries.upsert({ business_id: id, asked_by: who }, { onConflict: "business_id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  // Only a test run can be queued again: anything else may already have reached the broker.
  await db().from("enquiries").update({ status: "Queued", detail: null, asked_by: who }).eq("business_id", id).eq("status", "Test only");
  const { data: tracked } = await db().from("tracking").select("stage").eq("business_id", id).maybeSingle();
  if (!tracked || tracked.stage === "Shortlist") await moveTo(id, "Approached", who);
  await note(id, who, "Asked the agent to send the first enquiry");
  redirect(link(id));
}

export async function cancelEnquiry(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const { error } = await db().from("enquiries").delete().eq("business_id", id).eq("status", "Queued");
  if (error) throw new Error(error.message);
  await note(id, who, "Took the enquiry back off the agent's list");
  redirect(link(id));
}

export async function setNextStep(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const step = String(form.get("step") || "").trim();
  const due = String(form.get("due") || "") || null;
  if (!due && saysPass(step)) {
    const passed = await passDeal(id, step);
    if (passed.from) redirect(passedTo(link(id), passed.compose));
  }
  await saveTracking(id, { next_step: step || null, next_due: due, owner: who });
  if (step) await note(id, who, `Next step: ${step}`);
  redirect(link(id));
}

export async function addNote(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const text = String(form.get("text") || "").trim();
  if (text) await note(id, who, text);
  const passed = saysPass(text) ? await passDeal(id, text) : null;
  redirect(passed?.from ? passedTo(link(id), passed.compose) : link(id));
}

/**
 * Take a business off every list. Nothing is deleted: Restore brings it back as it was. Its Drive folder can go into
 * Acquisitions/Passed, Tom's place for businesses that are off the table.
 */
export async function archiveBusiness(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const { data: tracked } = await db().from("tracking").select("stage, drive_folder_id").eq("business_id", id).maybeSingle();
  await saveTracking(id, { archived_at: new Date().toISOString(), archived_by: who, ...(tracked ? {} : { stage: PASSED }) });
  await note(id, who, "Archived");
  if (form.get("move_folder") && tracked?.drive_folder_id && (await connection())) {
    try {
      const passed = await passedId();
      if (!passed) throw new Error("No Passed folder");
      await moveFile(tracked.drive_folder_id, passed);
      forgetFolders();
      await note(id, who, "Moved the Drive folder to Acquisitions/Passed");
    } catch {
      await note(id, who, "Couldn't move the Drive folder to Passed. Move it in Drive by hand.");
    }
  }
  redirect(saved(back(form, link(id))));
}

export async function restoreBusiness(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  await saveTracking(id, { archived_at: null, archived_by: null });
  await note(id, who, "Restored from the archive");
  redirect(saved(back(form, link(id))));
}

/**
 * Delete a business from the website right away, after a confirm. One added by hand goes completely. A listing found by
 * the bots would come back on their next run, so it leaves the pipeline, loses its card and worksheets, and is marked
 * Not for us in Find; its history stays. Its Drive folder goes to the Drive bin only when that box is ticked.
 */
export async function deleteBusiness(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  if (form.get("sure") !== "yes") redirect(back(form, "/pipeline"));
  const [{ data: business }, { data: tracked }] = await Promise.all([
    db().from("businesses").select("site").eq("id", id).maybeSingle(),
    db().from("tracking").select("drive_folder_id").eq("business_id", id).maybeSingle(),
  ]);
  if (!business) redirect(back(form, "/pipeline"));
  if (form.get("bin_folder") && tracked?.drive_folder_id && (await connection())) await binFile(tracked.drive_folder_id);
  const byHand = business.site === BY_HAND;
  for (const table of byHand ? ["worksheets", "activity", "reviews", "tracking"] : ["worksheets", "tracking"]) {
    const { error } = await db().from(table).delete().eq("business_id", id);
    if (error) throw new Error(error.message);
  }
  if (byHand) {
    const { error } = await db().from("businesses").delete().eq("id", id);
    if (error) throw new Error(error.message);
  } else {
    await db().from("reviews").upsert({ business_id: id, mark: "Not for us", marked_by: who, marked_at: new Date().toISOString() });
    await note(id, who, "Deleted from the pipeline");
  }
  const to = back(form, "/pipeline");
  redirect(to.startsWith("/b/") ? "/pipeline" : to);
}

/** Put a Drive folder that isn't linked to any business in the Drive bin, after a confirm. Only folders in Acquisitions. */
export async function binFolder(form: FormData): Promise<void> {
  await requireUser();
  const folder = folderId(form.get("folder"));
  if (form.get("sure") !== "yes" || !folder) redirect("/pipeline");
  const { data: linked } = await db().from("tracking").select("business_id").eq("drive_folder_id", folder).maybeSingle();
  const known = (await businessFolders()).some((f) => f.id === folder);
  if (linked || !known) throw new Error("Only a folder in Acquisitions that no business uses can be deleted here.");
  await binFile(folder);
  forgetFolders();
  redirect("/pipeline");
}

/**
 * Mark a listing as looked at, from Find or its page. Adding it to the pipeline happens on its page, with the Deal card.
 * Returns the mark to show. Everyone signed in sees the same marks.
 */
export async function setReview(id: string, mark: string): Promise<string> {
  const who = await requireUser();
  if (!MARKS.includes(mark)) throw new Error("Unknown mark");
  const reviews = db().from("reviews");
  const { error } = mark === "Not reviewed"
    ? await reviews.delete().eq("business_id", id)
    : await reviews.upsert({ business_id: id, mark, marked_by: who, marked_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  await note(id, who, mark === "Not reviewed" ? "Cleared the review mark" : `Marked ${mark}`);
  // Interested means go: the starter agent (bizbot/broker/starter.py) sends the first enquiry, or asks Tom to.
  if (mark === "Interested") await startWorkflow("agent-replies.yml");
  return mark;
}

const emailOf = (value: FormDataEntryValue | null) => {
  const text = String(value ?? "").trim().toLowerCase();
  return /^[\w.+'-]+@[\w-]+(\.[\w-]+)+$/.test(text) ? text : null;
};

/** Someone we email about this business: the email copier copies their emails to it. */
export async function addContact(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const email = emailOf(form.get("email"));
  // In Australian format (0411 705 913, (08) 9315 2700); a number from abroad is kept as typed.
  const typed = String(form.get("phone") ?? "").replace(/[^\d+() ;]/g, "").trim().slice(0, 60);
  const phone = tidyPhone(typed) ?? (typed || null);
  if (email || phone) {
    const role = ["Seller", "Broker", "Other"].includes(String(form.get("role"))) ? String(form.get("role")) : "Other";
    const row = { business_id: id, email, phone, name: words(form.get("name")), role, added_by: who };
    const { error } = email
      ? await db().from("contacts").upsert(row, { onConflict: "business_id,email" })
      : await db().from("contacts").insert(row);
    if (error) throw new Error(error.message);
    await note(id, who, `Added ${[row.name, email, phone].filter(Boolean).join(", ")} to the contacts (${role.toLowerCase()})`);
  }
  redirect(saved(back(form, link(id))));
}

export async function removeContact(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const contact = Number(form.get("contact"));
  const { data: c } = await db().from("contacts").select("id, email, name, phone").eq("id", contact).eq("business_id", id).maybeSingle();
  if (c) {
    await db().from("contacts").delete().eq("id", c.id);
    await note(id, who, `Removed ${c.name || c.email || c.phone} from the contacts`);
  }
  redirect(back(form, link(id)));
}

/** An email the copier couldn't place: its sender becomes a contact of the business Tom picks. */
export async function linkUnmatched(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  const gmailId = String(form.get("gmail_id") || "");
  const { data } = await db().from("unmatched_mail").select("sender, sender_name").eq("gmail_id", gmailId).maybeSingle();
  if (id && data?.sender) {
    await db().from("contacts").upsert({ business_id: id, email: data.sender, name: data.sender_name, role: "Other", added_by: who },
      { onConflict: "business_id,email" });
    await db().from("unmatched_mail").delete().eq("sender", data.sender);
    await note(id, who, `Added ${data.sender} to the contacts; the email copier will copy their emails on its next run`);
  }
  redirect(back(form, "/pipeline#emails"));
}

/** Not about any business: hide it, and the copier skips that sender from now on. */
export async function dismissUnmatched(form: FormData): Promise<void> {
  await requireUser();
  const { data } = await db().from("unmatched_mail").select("sender").eq("gmail_id", String(form.get("gmail_id") || "")).maybeSingle();
  if (data?.sender) await db().from("unmatched_mail").update({ dismissed: true }).eq("sender", data.sender);
  redirect("/pipeline#emails");
}

/** A real name the name finder found in the documents: Accept puts it on the card. */
export async function acceptName(form: FormData): Promise<void> {
  const who = await requireUser();
  const suggestion = Number(form.get("suggestion"));
  const { data } = await db().from("name_suggestions").select("business_id, name, source").eq("id", suggestion).maybeSingle();
  if (data) {
    await saveTracking(data.business_id, { display_name: data.name.slice(0, 120) });
    await db().from("name_suggestions").update({ status: "accepted" }).eq("id", suggestion);
    await note(data.business_id, who, `Renamed to ${data.name} (found by the name finder: ${data.source})`);
  }
  redirect(back(form, data ? link(data.business_id) : "/pipeline"));
}

export async function ignoreName(form: FormData): Promise<void> {
  await requireUser();
  await db().from("name_suggestions").update({ status: "ignored" }).eq("id", Number(form.get("suggestion")));
  redirect(back(form, "/pipeline"));
}

/** Save Find's current filters as something we look for. New listings that fit them are starred and emailed to Tom. */
export async function saveWatchRule(form: FormData): Promise<void> {
  const who = await requireUser();
  const name = words(form.get("name"))?.slice(0, 60);
  let filters: Record<string, string> = {};
  try {
    filters = JSON.parse(String(form.get("filters") || "{}"));
  } catch {
    filters = {};
  }
  if (name) {
    await db().from("watch_rules").insert({ name, filters, created_by: who });
    await logEvent("action", `Started watching "${name}"`, JSON.stringify(filters), who, "/find");
  }
  redirect(`/find?${new URLSearchParams(filters)}`);
}

export async function deleteWatchRule(form: FormData): Promise<void> {
  const who = await requireUser();
  const { data } = await db().from("watch_rules").delete().eq("id", Number(form.get("id"))).select("name").maybeSingle();
  if (data) await logEvent("action", `Stopped watching "${data.name}"`, null, who, "/find");
  redirect("/find");
}

/**
 * A deal button: queue the stage's email as a Gmail draft (the Apps Script makes it within 5 minutes) and move the
 * business on. The stage the page showed comes with the press, so a second press after the move does nothing.
 */
export async function pressButton(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const shown = String(form.get("stage"));
  const { data: tracked } = await db().from("tracking").select("stage").eq("business_id", id).maybeSingle();
  const button = buttonFor(shown);
  if (!button || tracked?.stage !== shown) redirect(link(id));
  // The stage's email opens at once in the Send now window, like the decision buttons' emails.
  const template = await buttonTemplate(button.template);
  const draft = template ? await proposeEmail(id, template, `Send this ${DEFAULT_TEMPLATES[template]?.name.toLowerCase() ?? "email"}?`) : null;
  if (button.to) await moveTo(id, button.to, who);
  else if (button.label === "Meet") await saveTracking(id, { status_note: "Asked for a meeting", status_note_at: new Date().toISOString(), status_note_by: who });
  await note(id, who, `Pressed ${button.label}`);
  const [path, hash] = back(form, link(id)).split("#");
  redirect(`${path}${draft ? `${path.includes("?") ? "&" : "?"}compose=${draft}` : ""}${hash ? `#${hash}` : ""}`);
}

/** Queue a follow-up draft, from Today or the business's page. The stage stays as it is. */
export async function draftFollowUp(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const key = String(form.get("template"));
  if (!/^follow_up_[123]$/.test(key)) throw new Error("Not a follow-up");
  const problem = await queueDraft(id, key, who);
  if (problem) redirect(`${link(id)}?draft=blocked`);
  await note(id, who, `${DEFAULT_TEMPLATES[key].name}: the email is on its way to Gmail drafts`);
  redirect(back(form, link(id)));
}

/** A draft Gmail refused, queued again; or a queued or refused one taken back. */
export async function retryDraft(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = Number(form.get("draft"));
  const { data } = await db().from("drafts").update({ status: "queued", error: null }).eq("id", id).eq("status", "failed").select("business_id").maybeSingle();
  if (data) await note(data.business_id, who, "Asked for the draft again");
  redirect(data ? link(data.business_id) : "/");
}

export async function cancelDraft(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = Number(form.get("draft"));
  const { data } = await db().from("drafts").update({ status: "cancelled" }).eq("id", id).in("status", ["queued", "failed"]).select("business_id").maybeSingle();
  if (data) await note(data.business_id, who, "Took a draft back before it reached Gmail");
  redirect(data ? link(data.business_id) : "/");
}

export async function setMeeting(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const day = String(form.get("meeting_on") || "") || null;
  await saveTracking(id, { meeting_on: day });
  await note(id, who, day ? `First meeting on ${day}` : "Cleared the meeting date");
  // A booked meeting is what First meet means: the business moves there now, not when the meeting was asked for.
  const { data: t } = await db().from("tracking").select("stage").eq("business_id", id).maybeSingle();
  if (day && t && STAGES.indexOf(t.stage) < STAGES.indexOf("First meet")) await moveTo(id, "First meet", who);
  redirect(link(id));
}

export async function saveTemplate(form: FormData): Promise<void> {
  const who = await requireUser();
  const key = String(form.get("key"));
  // However Tom wrote the names ({first name}, {{ Name }}), they're saved the desk's way.
  const subject = tidyPlaceholders(String(form.get("subject") || "").trim());
  const body = tidyPlaceholders(String(form.get("body") || "").replace(/\r\n/g, "\n").trim());
  if (!DEFAULT_TEMPLATES[key] || !subject || !body) redirect("/templates?saved=empty");
  const unknown = unknownPlaceholders(subject + body);
  if (unknown.length) redirect(`/templates?unknown=${encodeURIComponent(unknown.join(","))}&key=${key}#${key}`);
  const { error } = await db().from("templates").upsert({ key, subject, body, updated_by: who, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  await logEvent("action", `Changed the ${DEFAULT_TEMPLATES[key].name} email`, null, who, "/templates");
  redirect(`/templates?saved=${key}#${key}`);
}

export async function resetTemplate(form: FormData): Promise<void> {
  const who = await requireUser();
  const key = String(form.get("key"));
  const { error } = await db().from("templates").delete().eq("key", key);
  if (error) throw new Error(error.message);
  await logEvent("action", `Put the ${DEFAULT_TEMPLATES[key]?.name ?? key} email back to the starting version`, null, who, "/templates");
  redirect(`/templates?saved=${key}#${key}`);
}

export async function saveSettings(form: FormData): Promise<void> {
  const who = await requireUser();
  const booking = String(form.get("booking_link") || "").trim();
  const name = String(form.get("my_name") || "").trim();
  if (booking && !/^https:\/\/\S+$/.test(booking)) redirect("/templates?saved=badlink#settings");
  const at = new Date().toISOString();
  const { error } = await db().from("settings").upsert([
    { key: "booking_link", value: booking, updated_by: who, updated_at: at },
    { key: "my_name", value: name || "Tom", updated_by: who, updated_at: at },
  ]);
  if (error) throw new Error(error.message);
  await logEvent("action", "Changed the email settings", null, who, "/templates");
  redirect("/templates?saved=settings#settings");
}

/**
 * Tom's one-line status for a business, finer than its stage ("Meeting Fri 11 Dec with the broker about the offer").
 * Called from the card, the quick view and the business page; answers instead of redirecting, so the line updates in
 * place. Each change is kept in the history.
 */
export async function saveStatusNote(id: string, text: string): Promise<{ ok: boolean; at?: string; by?: string; problem?: string; passed?: boolean; compose?: number | null }> {
  const who = await requireUser();
  const note_ = text.replace(/\s+/g, " ").trim().slice(0, 200) || null;
  const at = new Date().toISOString();
  const { data, error } = await db().from("tracking").update({ status_note: note_, status_note_at: note_ ? at : null, status_note_by: note_ ? who : null })
    .eq("business_id", id).select("business_id");
  if (error || !data?.length) return { ok: false, problem: error?.message ?? "This business isn't in the pipeline." };
  await note(id, who, note_ ? `Status: ${note_}` : "Cleared the status note");
  if (saysPass(note_)) {
    const passed = await passDeal(id, note_ ?? "");
    if (passed.from) return { ok: true, at, by: who, passed: true, compose: passed.compose };
  }
  await wakeAgentsNow(who, link(id)).catch(() => {});
  return { ok: true, at, by: who };
}

/** A new Google Sheet or Doc in the business's Drive folder, then back to the business with a link to open it. */
export async function createDriveFile(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const kind = form.get("kind") === "doc" ? "doc" : "sheet";
  const { data: tracked } = await db().from("tracking").select("drive_folder_id").eq("business_id", id).maybeSingle();
  if (!tracked?.drive_folder_id) redirect(`${link(id)}?drive=no-folder`);
  const name = folderSafe(words(form.get("name")) ?? (kind === "sheet" ? "New sheet" : "New document"));
  let made: { id: string; link: string };
  try {
    made = await createGoogleFile(tracked.drive_folder_id, name, kind);
  } catch (e) {
    await logEvent("problem", `Couldn't make a Google ${kind}`, e instanceof Error ? e.message : String(e), who, link(id));
    redirect(`${link(id)}?drive=${e instanceof DriveDisconnected ? "disconnected" : "failed"}`);
  }
  await note(id, who, `Made the Google ${kind === "sheet" ? "Sheet" : "Doc"} ${name} in the Drive folder`);
  redirect(`${link(id)}?drive=made&file=${encodeURIComponent(made.link)}`);
}

/** The AI spending page: a monthly cap, overall ('all') or for one helper. Blank means no cap of its own. */
export async function setAiCap(form: FormData): Promise<void> {
  const who = await requireUser();
  const helper = String(form.get("helper") || "").trim().slice(0, 80);
  const raw = String(form.get("cap") ?? "").replace(/[$,\s]/g, "");
  const cap = raw === "" ? null : Number(raw);
  if (!helper || (cap !== null && (!Number.isFinite(cap) || cap < 0 || cap > 10_000))) redirect("/ai?saved=badcap#caps");
  if (helper === "all" && cap === null) redirect("/ai?saved=needcap#caps");
  const { error } = await db().from("ai_caps").upsert({ helper, monthly_usd: cap, updated_by: who, updated_at: new Date().toISOString() }, { onConflict: "helper" });
  if (error) throw new Error(error.message);
  await logEvent("action", helper === "all" ? `Set the monthly AI cap to $${cap}` : `Set ${helper}'s AI cap to ${cap === null ? "none of its own" : `$${cap}`}`, null, who, "/ai");
  redirect(saved("/ai#caps"));
}

/** Switches one helper, or every AI helper ('all'), on or off. */
export async function switchAiHelper(form: FormData): Promise<void> {
  const who = await requireUser();
  const helper = String(form.get("helper") || "").trim().slice(0, 80);
  const on = form.get("on") === "1";
  if (!helper) redirect("/ai");
  const { data: row } = await db().from("ai_caps").select("monthly_usd").eq("helper", helper).maybeSingle();
  const { error } = await db().from("ai_caps").upsert({
    helper, monthly_usd: row?.monthly_usd ?? (helper === "all" ? 20 : null), enabled: on, updated_by: who, updated_at: new Date().toISOString(),
  }, { onConflict: "helper" });
  if (error) throw new Error(error.message);
  await logEvent("action", `${on ? "Switched on" : "Switched off"} ${helper === "all" ? "every AI helper" : helper}`, null, who, "/ai");
  redirect(saved("/ai#caps"));
}

/** Adds or changes a model's price, dollars per million tokens, for any provider. */
export async function saveAiPrice(form: FormData): Promise<void> {
  const who = await requireUser();
  const text = (key: string) => String(form.get(key) ?? "").trim();
  const num = (key: string) => {
    const v = text(key).replace(/[$,\s]/g, "");
    return v === "" ? null : Number(v);
  };
  const model = text("model").slice(0, 120), provider = text("provider").toLowerCase().slice(0, 40);
  const row = {
    model, provider, input: num("input"), output: num("output"), cache_read: num("cache_read"), cache_write: num("cache_write"),
    long_over: num("long_over"), long_input: num("long_input"), long_output: num("long_output"), note: text("note").slice(0, 300) || null,
    updated_by: who, updated_at: new Date().toISOString(),
  };
  const numbers = [row.input, row.output, row.cache_read, row.cache_write, row.long_over, row.long_input, row.long_output];
  if (!model || !provider || row.input === null || row.output === null || numbers.some((v) => v !== null && (!Number.isFinite(v) || v < 0))) {
    redirect("/ai?saved=badprice#prices");
  }
  const { error } = await db().from("ai_prices").upsert(row, { onConflict: "model" });
  if (error) throw new Error(error.message);
  await logEvent("action", `Set the price of ${model} (${provider}): $${row.input} in, $${row.output} out per million tokens`, null, who, "/ai");
  redirect(saved("/ai#prices"));
}

/**
 * A task Tom or Chen adds on a deal. "I'll do it" keeps it his: marked own, so no agent reads, does or closes it
 * (bizbot/broker/toms.py). "Agents do it" goes to the task router.
 */
export async function askOnDeal(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const text = String(form.get("text") || "").replace(/\s+/g, " ").trim().slice(0, 300);
  const own = form.get("to") === "me";
  const picked = String(form.get("day") || "");
  const day = picked && !dayProblem(picked, today()) ? picked : null;
  // "Send an email to pass on this business" is his decision made: the deal moves and the email opens now, with no wait
  // for an agent (two deals sat for days as tasks).
  if (saysPass(text)) {
    const passed = await passDeal(id, text, { again: true });
    if (passed.from || passed.compose) redirect(passedTo(back(form, `${link(id)}#actions`), passed.compose));
  }
  if (text) {
    if (own) {
      const { error } = await db().from("actions").insert({ business_id: id, kind: "ask", title: text, proposed_by: who, payload: { own: true, ...(day ? { due_on: day } : {}) } });
      if (error) throw new Error(error.message);
      await note(id, who, `Added their own task: ${text}${day ? ` (${shortDay(day)})` : ""}`);
      redirect(saved(back(form, `${link(id)}#actions`)));
    }
    // The agents read the day in the words.
    const { error } = await db().from("actions").insert({ business_id: id, kind: "ask", title: day ? `${text} (${day})` : text, proposed_by: who });
    if (error) throw new Error(error.message);
    await note(id, who, `Added to the Actions box: ${text}`);
    // The task router looks at it now (bizbot/broker/router.py) and hands it to the agent that can do it, within minutes.
    await startWorkflow("agent-replies.yml");
  }
  redirect(saved(back(form, `${link(id)}#actions`)));
}

/** "Let the agents do it" on a task he kept for himself: it goes to the task router like one typed for them now. */
export async function giveToAgents(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || ""), action = Number(form.get("action"));
  const { data: a } = await db().from("actions").select("title, payload").eq("id", action).eq("business_id", id).eq("status", "open").maybeSingle();
  const payload = { ...((a?.payload ?? {}) as Record<string, unknown>) };
  if (a && payload.own) {
    delete payload.own;
    // A reminder is kept in the agents' name so it shows on his list; the router reads only tasks from a person.
    const { error } = await db().from("actions").update({ payload, proposed_by: who, key: null, created_at: new Date().toISOString() }).eq("id", action);
    if (error) throw new Error(error.message);
    await note(id, who, `Gave it to the agents: ${a.title}`);
    await startWorkflow("agent-replies.yml");
  }
  redirect(saved(back(form, `${link(id)}#actions`)));
}

/** Done or Skip on an item in the Actions box. Remembered by key, so it doesn't come back. */
export async function closeWaiting(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id"));
  const key = String(form.get("key") || "");
  const decision = form.get("decision") === "skipped" ? "skipped" : "done";
  const title = String(form.get("title") || "").slice(0, 300);
  const decided = { status: decision, decided_by: who, decided_at: new Date().toISOString() };
  const ask = /^ask:(\d+)$/.exec(key);
  const { error } = ask
    ? await db().from("actions").update(decided).eq("id", Number(ask[1])).eq("business_id", id)
    : await db().from("actions").upsert(
      { business_id: id, key, kind: key.split(":")[0] || "item", title: title || key, proposed_by: "Deal desk", ...decided },
      { onConflict: "business_id,key" },
    );
  if (error) throw new Error(error.message);
  await note(id, who, `${decision === "done" ? "Done" : "Skipped"}: ${title || key}`);
  const compose = ask && decision === "done" ? await afterAgentDone(id, Number(ask[1])) : null;
  if (ask && decision === "done" && form.get("agent_next") === "yes") {
    const started = await startWorkflow("agent-replies.yml");
    if (started.problem) await logEvent("error", `Couldn't start the agent's next step: ${started.problem}`, id, who, link(id));
  } else if (decision !== "done") {
    await wakeAgentsNow(who, link(id)).catch(() => {});
  }
  const [path, hash] = saved(back(form, `${link(id)}#actions`)).split("#");
  redirect(`${path}${compose ? `&compose=${compose}` : ""}${hash ? `#${hash}` : ""}`);
}

/**
 * "Read the documents" on a deal page: the reader on GitHub reads the deal's Drive folder on its next run, which this
 * starts straight away when it can (otherwise within 30 minutes).
 */
export async function requestRead(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  if (!id) redirect("/");
  const { error } = await db().from("read_requests").upsert({ business_id: id, requested_by: who, requested_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  await note(id, who, "Asked the reader to read the documents");
  const started = await startWorkflow("agent-replies.yml");
  if (started.problem) await logEvent("error", `Couldn't start the document reader: ${started.problem}`, id, who, link(id));
  redirect(`${link(id)}#documents`);
}

/**
 * "Let the agent sign it" on a broker's confidentiality form: queued on the item, and the signing run on GitHub starts
 * at once (it also checks hourly). The agent stops and says why if the agreement isn't plain or the form asks
 * something Tom's details don't answer.
 */
export async function requestSigning(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  const actionId = Number(form.get("action"));
  const { data: row, error } = await db().from("actions").select("payload").eq("id", actionId).eq("business_id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) redirect(back(form, link(id)));
  const payload = { ...(row.payload ?? {}), sign: { state: "queued", requested_by: who, requested_at: new Date().toISOString() } };
  const { error: saveError } = await db().from("actions").update({ payload }).eq("id", actionId);
  if (saveError) throw new Error(saveError.message);
  await note(id, who, "Asked the agent to complete the broker's confidentiality form");
  await logTodo({ by: who, business_id: id, item_key: `ask:${String(form.get("action") || "")}`, item_kind: "ask", agent_kind: "nda", event: "sign_requested", title: "Let the agent sign it" });
  const started = await startWorkflow("agent-sign.yml");
  if (started.problem) await logEvent("error", `Couldn't start the form signer: ${started.problem}`, id, who, link(id));
  redirect(back(form, `${link(id)}#actions`));
}

export async function saveBuyerDetails(form: FormData): Promise<void> {
  const who = await requireUser();
  const details = Object.fromEntries(BUYER_FIELDS.map(([key]) => [key, String(form.get(key) || "").trim().slice(0, 600)]).filter(([, v]) => v));
  const { error } = await db().from("settings").upsert({ key: "agent_buyer", value: JSON.stringify(details), updated_by: who, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  await logEvent("action", "Changed Tom's details for broker forms", null, who, "/templates");
  redirect("/templates?saved=buyer#buyer");
}

/**
 * Tom's yes to the agent's proposed email: sent from his Gmail within 5 minutes by the email copier. If he edited it,
 * his version goes, and the agent keeps both to learn how he writes.
 */
export async function approveProposal(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  const draftId = Number(form.get("draft"));
  const { data: d, error } = await db().from("drafts").select("id, business_id, body, question, subject, status, recipients, template").eq("id", draftId).eq("business_id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!d || d.status !== "proposed") redirect(back(form, `${link(id)}#actions`));
  const body = String(form.get("body") ?? d.body).replace(/\r\n/g, "\n").trim();
  if (!body || /\[[^\]]*\]/.test(body)) redirect(back(form, `${link(id)}#actions`));
  const changed = body !== d.body.trim();
  // Times that have passed never go to a broker: the window opens again, with new ones unless he changed the email himself.
  if (d.template === "meet_times" && staleTimes(body, today())) {
    await db().from("drafts").update({ body: changed ? body : await freshTimes(id) }).eq("id", d.id).eq("status", "proposed");
    const [path, hash] = back(form, `${link(id)}#actions`).split("#");
    redirect(`${path}${path.includes("?") ? "&" : "?"}compose=${d.id}&stale=1#${hash ?? "actions"}`);
  }
  const typed = form.get("to") === null ? null : String(form.get("to")).split(/[,;\s]+/).map((e) => emailOf(e)).filter(Boolean) as string[];
  const recipients = typed ?? ((d as { recipients?: string[] }).recipients ?? []);
  if (!recipients.length) redirect(back(form, `${link(id)}#actions`));
  if (typed?.length) {
    for (const email of typed) {
      await db().from("contacts").upsert({ business_id: id, email, role: "Broker", added_by: who }, { onConflict: "business_id,email", ignoreDuplicates: true });
    }
  }
  // The signed NDA: only the website can attach the file, so it's sent here and never queued for the email copier.
  if (d.template === SIGNED_NDA) {
    await db().from("drafts").update({ body, recipients }).eq("id", d.id).eq("status", "proposed");
    const { sendSigned } = await import("./nda-actions");
    const result = await sendSigned(d.id);
    const [path, hash] = back(form, `${link(id)}#actions`).split("#");
    // "It didn't go" only when that's certain: the email is still here to send. Otherwise another window sent it, or a task says to check Gmail.
    const { data: still } = result.ok ? { data: null } : await db().from("drafts").select("status").eq("id", d.id).maybeSingle();
    const say = result.ok ? "sent=now" : still?.status === "proposed" ? `compose=${d.id}&unsent=1` : "";
    redirect(`${path}${say ? `${path.includes("?") ? "&" : "?"}${say}` : ""}#${hash ?? "actions"}`);
  }
  const { error: saveError } = await db().from("drafts").update({ body, recipients, status: "queued", send: true }).eq("id", d.id).eq("status", "proposed");
  if (saveError) throw new Error(saveError.message);
  await db().from("agent_lessons").insert({ business_id: id, kind: "reply", question: d.question, answer: changed ? "changed" : "yes",
    before: changed ? d.body : null, after: changed ? body : null, decided_by: who });
  await note(id, who, `Said yes${changed ? " (with changes)" : ""}: ${d.question ?? d.subject}`);
  await logTodo({ by: who, business_id: id, item_key: `proposal:${d.id}`, item_kind: "proposal", agent_kind: "reply", event: changed ? "changed" : "approved",
    title: d.question ?? d.subject, since: String(form.get("since") || "") || null });
  const now = await sendApproved(d.id, who);
  // The page shows "Sent" (went now) or "Sending in a few minutes" (the email copier sends it).
  const [path, hash] = back(form, `${link(id)}#actions`).split("#");
  redirect(`${path}${path.includes("?") ? "&" : "?"}sent=${now ? "now" : "soon"}#${hash ?? "actions"}`);
}

/** Tom's no to the agent's proposed email, with why if he says: the agent reads it before its next proposal. */
export async function declineProposal(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  const draftId = Number(form.get("draft"));
  const why = String(form.get("note") || "").trim().slice(0, 300);
  const { data: d } = await db().from("drafts").select("id, question, subject, status").eq("id", draftId).eq("business_id", id).maybeSingle();
  if (!d || d.status !== "proposed") redirect(back(form, `${link(id)}#actions`));
  await db().from("drafts").update({ status: "cancelled" }).eq("id", d.id);
  await db().from("agent_lessons").insert({ business_id: id, kind: "reply", question: d.question, answer: "no", note: why || null, decided_by: who });
  await note(id, who, `Said no: ${d.question ?? d.subject}${why ? ` (${why})` : ""}`);
  await logTodo({ by: who, business_id: id, item_key: `proposal:${d.id}`, item_kind: "proposal", agent_kind: "reply", event: "declined",
    title: d.question ?? d.subject, detail: why ? { why } : null, since: String(form.get("since") || "") || null });
  // "No, I want to pass" is an answer about the deal, not only the email (on one deal he said it twice, and nothing moved).
  if (form.get("pass") === "yes" || saysPass(why)) {
    const passed = await passDeal(id, why);
    if (passed.from) redirect(passedTo(back(form, `${link(id)}#actions`), passed.compose));
  }
  redirect(saved(back(form, `${link(id)}#actions`)));
}

/** The "Pass on the business" button beside an email. Its own action: React drops a button's name and value when the button has an action. */
export async function passOnProposal(form: FormData): Promise<void> {
  form.set("pass", "yes");
  await declineProposal(form);
}

/**
 * Tom is passing on the business, wherever he said it (a no to an email, "Not needed", a typed task, a note): the deal
 * moves to Passed now, his words are kept as a lesson, and his Not for us email is ready for his yes. Returns the stage
 * it left (null when it had already passed, so nothing changed) and the email to open.
 * again: open the email even when the deal had already passed. email: false when the broker already knows.
 */
export async function passDeal(id: string, said: string, opts: { again?: boolean; email?: boolean } = {}): Promise<{ from: string | null; compose: number | null }> {
  const who = await requireUser();
  const { data: t } = await db().from("tracking").select("stage, archived_at").eq("business_id", id).maybeSingle();
  if (!t || t.archived_at) return { from: null, compose: null };
  const from = t.stage === PASSED ? null : (t.stage as string);
  const words = said.replace(/\s+/g, " ").trim().slice(0, 200);
  if (opts.email === false) {
    // Maia writes the email for a deal moved to Passed unless this is here (after_toms_changes in manager.py).
    const { error } = await db().from("actions").upsert({ business_id: id, key: "pass_email", kind: "ask", title: "Passed without an email to the broker",
      proposed_by: "Deal desk", status: "done", decided_by: who, decided_at: new Date().toISOString() }, { onConflict: "business_id,key" });
    if (error) throw new Error(error.message);
  }
  if (from) {
    await moveTo(id, PASSED, who);
    await note(id, who, words ? `Passed, from these words: "${words}"` : "Passed on the business");
    await db().from("agent_lessons").insert({ business_id: id, kind: "continue", question: `Go on with this deal? It was at ${from}`, answer: "no", note: words || null, decided_by: who });
  }
  const compose = opts.email !== false && (from || opts.again) ? await decisionEmail(id, "pass") : null;
  return { from, compose };
}

/** Undo on a pass: the deal goes back to the stage it left, and the unsent email to the broker is dropped. */
export async function unpassDeal(id: string, stage: string): Promise<void> {
  const who = await requireUser();
  const { data: t } = await db().from("tracking").select("stage").eq("business_id", id).maybeSingle();
  if (t?.stage !== PASSED || !STAGES.includes(stage)) return;
  await db().from("drafts").update({ status: "cancelled" }).eq("business_id", id).eq("template", "pass").eq("status", "proposed");
  await db().from("agent_lessons").delete().eq("business_id", id).eq("kind", "continue").eq("answer", "no").eq("question", `Go on with this deal? It was at ${stage}`);
  await moveTo(id, stage, who);
}

const PASS_EMAILS = ["pass", "gone"];

/**
 * Tom's yes to pass emails he pressed Send on: each is marked to go, then they go one after the other once the page has
 * answered. One that needs a look (no address, a gap in it) stays where it is. If the website stops halfway, the ones
 * left are in the queue, and the email copier sends them within 5 minutes.
 */
async function sendPasses(ids: number[], who: string): Promise<number> {
  const { data } = await db().from("drafts").select("id, business_id, body, recipients, subject, question").in("id", ids).in("template", PASS_EMAILS).eq("status", "proposed");
  const going: number[] = [];
  for (const d of (data ?? []).filter(sendable)) {
    const { data: mine } = await db().from("drafts").update({ status: "queued", send: true }).eq("id", d.id).eq("status", "proposed").select("id");
    if (!mine?.length) continue; // another window got there first
    going.push(d.id);
    await note(d.business_id, who, `Said yes: ${d.question ?? d.subject}`);
    await logTodo({ by: who, business_id: d.business_id, item_key: `proposal:${d.id}`, item_kind: "proposal", agent_kind: "reply", event: "approved", title: d.question ?? d.subject, since: null });
  }
  after(async () => { for (const id of going) await sendApproved(id, who).catch(() => false); });
  return going.length;
}

/** "Send them all" on the Dashboard's pass card, for the emails it lists. */
export async function sendPassEmails(form: FormData): Promise<void> {
  const who = await requireUser();
  const sent = await sendPasses(form.getAll("draft").map(Number).filter(Boolean), who);
  redirect(sent ? "/?cheer=passing#passes" : "/#passes");
}

/**
 * The tidy-up on the Dashboard, for deals Tom already said he's passing on: Pass on one (its email opens for his yes,
 * as with any pass), Keep one, or "Pass and email all", which says what it does: they move to Passed and his Not for us
 * email goes to each broker.
 */
export async function tidyPassed(form: FormData): Promise<void> {
  const who = await requireUser();
  const ids = form.getAll("deal").map(String);
  if (form.get("do") === "keep") {
    await note(ids[0], who, KEEPING);
    redirect(saved("/"));
  }
  const passed = [];
  for (const id of ids) passed.push({ id, ...await passDeal(id, String(form.get(`said:${id}`) || ""), { email: form.get(`email:${id}`) === "yes" }) });
  if (passed.length === 1) redirect(passedTo("/", passed[0].compose));
  const sent = await sendPasses(passed.flatMap((p) => p.compose ?? []), who);
  redirect(`/?cheer=${sent ? "passing" : "passed"}#passes`);
}

/**
 * The buttons on a business's next move that aren't a stage button or the big decision: pass, keep it, a reminder, an
 * email in his own words, or "I did it" ("I called them" asks what happened: happened-actions.ts). Each one leaves a fact behind, so the next question comes up by itself.
 */
export async function answerMove(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  const choice = String(form.get("do") || "");
  const here = back(form, `${link(id)}#actions`);
  if (choice === "pass") {
    const passed = await passDeal(id, "", { again: true });
    redirect(passedTo(here, passed.compose));
  }
  if (choice === "keep") { await note(id, who, KEEPING); redirect(saved(here)); }
  const { data: t } = await db().from("tracking").select("stage, status_note, next_step, approached_on").eq("business_id", id).maybeSingle();
  if (!t) redirect(here);
  const [path, hash] = here.split("#");
  const follow = /^follow_up_[123]$/.test(choice);
  if (choice === "nudge" || choice === "write" || follow) {
    const draft = follow ? await proposeEmail(id, choice, "Send this follow-up?") : choice === "nudge" ? await proposeEmail(id, "reminder", "Send this reminder?") : await proposeEmail(id, "write", "What do you want to say?", {}, 0);
    redirect(`${path}${path.includes("?") ? "&" : "?"}${draft ? `compose=${draft}` : `draft=${choice === "write" ? "write" : "nudge"}`}#${hash ?? "actions"}`);
  }
  if (choice === "done" && form.get("state") === "own_step") {
    await saveTracking(id, { next_step: null, next_due: null });
    await note(id, who, `Did it: ${t.next_step ?? "the next step"}`);
    redirect(saved(here));
  }
  const said = { sent: "Sent the enquiry myself", bundle_ready: "The deal bundle is ready", done: `Done: ${t.status_note ?? "the last step"}`.slice(0, 200) }[choice];
  if (!said) redirect(here);
  if (choice === "sent" && !t.approached_on) await saveTracking(id, { approached_on: today() });
  await saveTracking(id, { status_note: said, status_note_at: new Date().toISOString(), status_note_by: who });
  await note(id, who, `Status: ${said}`);
  redirect(saved(here));
}

const DECISION_TEMPLATE: Record<string, string> = { meet: "meet_times", more: "more_info", pass: "pass", gone: "gone" };
const DECISION_QUESTION: Record<string, string> = {
  meet: "Send this to ask for a meeting?", more: "Send this to ask for what's missing?", pass: "Send this to let them know you're passing?",
  gone: "Send this to thank the broker and ask to hear if it falls through?",
  bundle: "Send your next questions, to get to an offer?",
};

/** The decision's email as a proposal (Tom's template, no AI): returns its id, or null when there's no one to send it to. */
async function decisionEmail(id: string, choice: string, missing: string[] = []): Promise<number | null> {
  if (!DECISION_TEMPLATE[choice]) return null;
  const list = missing.length ? missing.map((m) => `- ${m}`).join("\n") : "- The latest profit and loss statements\n- The lease terms";
  return proposeEmail(id, DECISION_TEMPLATE[choice], DECISION_QUESTION[choice], { missing: list });
}

/**
 * What an agent's task does when Tom says yes, from Today or the deal page alike. Returns an email to open in the send
 * window, if there is one.
 * - "Pass and email the broker" on a listing the broker says is gone (Tom, 17 Dec: there was no button to pass and write
 *   back, and the email should be one click): the deal moves to Passed and the Not for us email opens, ready to send.
 * - "Add it to my calendar": the meeting goes into Tom's Google Calendar (unless it's there already).
 */
export async function afterAgentDone(id: string, actionId: number): Promise<number | null> {
  const who = await requireUser();
  const { data: act } = await db().from("actions").select("payload").eq("id", actionId).eq("business_id", id).maybeSingle();
  const p = (act?.payload ?? {}) as { kind?: string; day?: string; time?: string | null; event_title?: string; deal?: string };
  // The NDA is signed: the deal is at NDA signed now, not when an agent next reads the emails (National Edtech, 17 Dec).
  if (p.kind === "nda") {
    const { data: t } = await db().from("tracking").select("stage").eq("business_id", id).maybeSingle();
    if (t && STAGES.indexOf(t.stage) < STAGES.indexOf("NDA signed") && t.stage !== PASSED) await moveTo(id, "NDA signed", who);
    return null;
  }
  if (p.kind === "not_available") {
    await moveTo(id, PASSED, who);
    return decisionEmail(id, "gone");
  }
  if (p.kind === "calendar_add" && p.day && p.event_title) {
    try {
      const made = await addCalendarEvent({ day: p.day, time: p.time, title: p.event_title, deal: p.deal ?? "", details: `From the Deal desk: ${link(id)}` });
      await note(id, who, made.existed ? `The meeting was already in the calendar: ${made.link}` : `Added the meeting to the calendar: ${made.link}`);
    } catch (e) {
      await logEvent("problem", "Couldn't add the meeting to the calendar", e instanceof Error ? e.message : String(e), who, link(id));
    }
  }
  return null;
}

/** An email from Tom's template, saved for the Send now window (nothing goes until Tom presses Send). Its id, or null. */
async function proposeEmail(id: string, template: string, question: string, extra: Record<string, string> = {}, quietDays = template === "pass" || template === "gone" ? 60 : 7): Promise<number | null> {
  try {
    // Never the same email twice (Rockingham, 14 Dec: Meet and the analyst's "Let's meet" both sent one to Bonza). One
    // of this kind already waiting opens again; one already on its way or sent this week means no new one.
    // quietDays 0: his own words, so only one he hasn't finished opens again.
    const since = new Date(Date.now() - (quietDays || 60) * 864e5).toISOString();
    const { data: same } = await db().from("drafts").select("id, status").eq("business_id", id).eq("template", template)
      .in("status", quietDays ? ["proposed", "queued", "sending", "in_gmail", "sent"] : ["proposed"]).gte("made_at", since).order("id", { ascending: false }).limit(1);
    if (same?.length) return same[0].status === "proposed" ? same[0].id : null;
    const c = await compose(id, template, extra);
    const { data, error } = await db().from("drafts").insert({
      business_id: id, template, recipients: c.to, subject: c.subject, body: c.body, thread_id: c.thread_id,
      made_by: "Agent", status: "proposed", question,
    }).select("id").single();
    if (error) throw new Error(error.message);
    return data.id as number;
  } catch (e) {
    await logEvent("problem", "Couldn't write the decision's email", e instanceof Error ? e.message : String(e), "Agent", link(id));
    return null;
  }
}

/** A proposed email, for the window that opens after a decision. */
export async function proposalToSend(draftId: number): Promise<{ id: number; business_id: string; to: string; subject: string; body: string; question: string; name: string; canPass: boolean; file: string | null } | null> {
  await requireUser();
  const { data: d } = await db().from("drafts").select("id, business_id, recipients, subject, body, question, status, template").eq("id", draftId).maybeSingle();
  if (!d || d.status !== "proposed") return null;
  if (d.template === "meet_times" && staleTimes(d.body ?? "", today())) {
    d.body = await freshTimes(d.business_id);
    await db().from("drafts").update({ body: d.body }).eq("id", d.id).eq("status", "proposed");
  }
  const [{ data: b }, { data: t }] = await Promise.all([
    db().from("businesses").select("name").eq("id", d.business_id).maybeSingle(),
    db().from("tracking").select("display_name, stage").eq("business_id", d.business_id).maybeSingle(),
  ]);
  const { data: f } = d.template === SIGNED_NDA ? await db().from("actions").select("payload").eq("business_id", d.business_id).eq("key", `attach:${d.id}`).maybeSingle() : { data: null };
  return { file: (f?.payload as { name?: string } | undefined)?.name ?? null, canPass: Boolean(t) && t?.stage !== PASSED && d.template !== SIGNED_NDA, id: d.id, business_id: d.business_id, to: (d.recipients ?? []).join(", "), subject: d.subject ?? "", body: d.body ?? "",
    question: d.question ?? "Send this email?", name: t?.display_name || b?.name || "" };
}

/**
 * Tom's decision on the analyst's review: meet the owner, ask the broker for more first, or pass. Kept as a lesson the
 * analyst reads next time. Meet and more start the agent's run, which proposes the email for Tom's yes; pass moves the
 * deal to Passed.
 */
export async function decideDeal(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  const choice = String(form.get("choice") || "");
  const why = String(form.get("note") || "").trim().slice(0, 300);
  if (!["meet", "bundle", "more", "pass"].includes(choice)) redirect(back(form, `${link(id)}#actions`));
  // From the analyst's task, or straight from the review on the deal page (Tom, 17 Dec: "no option to pass and have it
  // send the email" once the task was gone). Deciding from the review closes any decision task still open.
  const actionId = Number(form.get("action") || 0);
  const { data: a } = actionId
    ? await db().from("actions").select("id, title, payload, created_at, status").eq("id", actionId).eq("business_id", id).maybeSingle()
    : { data: null };
  if (actionId && (!a || a.status !== "open")) redirect(back(form, `${link(id)}#actions`));
  const { data: ev } = a ? { data: null } : await db().from("evaluations").select("analysis").eq("business_id", id).maybeSingle();
  const review = (ev?.analysis ?? null) as { recommend?: string; missing?: string[] } | null;
  // followed: the website writes the email now, so the agents' run doesn't write a second one.
  const payload = { ...(a?.payload ?? { recommend: review?.recommend, missing: review?.missing }), decision: choice, decided_note: why || null, followed: true };
  const decided = { status: "done", decided_by: who, decided_at: new Date().toISOString() };
  if (a) {
    const { error } = await db().from("actions").update({ ...decided, payload }).eq("id", a.id);
    if (error) throw new Error(error.message);
  } else {
    const { data: open } = await db().from("actions").select("id, payload").eq("business_id", id).eq("status", "open");
    for (const o of (open ?? []).filter((o) => (o.payload as { kind?: string } | null)?.kind === "decide"))
      await db().from("actions").update({ ...decided, payload: { ...(o.payload as object), decision: choice, followed: true } }).eq("id", o.id);
  }
  const question = a?.title ?? "The agent's review on the deal page";
  await db().from("agent_lessons").insert({ business_id: id, kind: "continue", question, answer: choice === "meet" || choice === "bundle" ? "yes" : choice === "pass" ? "no" : "more",
    note: [`The analyst said ${String(payload.recommend ?? "").replace("_", " ")}`, why].filter(Boolean).join(". "), decided_by: who });
  const words = { meet: "Let's meet the owner", bundle: "Build the deal bundle", more: "Ask for more first", pass: "Pass and email the broker" }[choice];
  await note(id, who, `${words}${why ? ` (${why})` : ""}`);
  await logTodo({ by: who, business_id: id, item_key: a ? `ask:${a.id}` : `review:${id}`, item_kind: "ask", agent_kind: "decide", event: "decided", title: question,
    detail: { choice, recommend: payload.recommend ?? null, why: why || null }, since: a?.created_at });
  if (choice === "pass") await moveTo(id, PASSED, who);
  else if (choice === "bundle") await moveTo(id, "Deal bundle", who);
  // The email that goes with the decision, from Tom's own template, ready at once: it opens for Tom to send now.
  const draft = await decisionEmail(id, choice, payload.missing as string[] | undefined);
  const [path, hash] = back(form, `${link(id)}#actions`).split("#");
  redirect(`${path}${path.includes("?") ? "&" : "?"}cheer=${choice}${draft ? `&compose=${draft}` : ""}#${hash ?? "actions"}`);
}

/** Tom plans a task for a day: it leaves today's list and waits on that day under Coming up. A blank day takes it back. */
export async function planTask(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  const action = Number(form.get("action"));
  const day = String(form.get("day") || "");
  const { data: a } = await db().from("actions").select("payload, title").eq("id", action).eq("business_id", id).maybeSingle();
  if (!a) redirect(back(form, `${link(id)}#actions`));
  const payload = { ...((a.payload ?? {}) as Record<string, unknown>) };
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) payload.due_on = day; else delete payload.due_on;
  const { error } = await db().from("actions").update({ payload }).eq("id", action);
  if (error) throw new Error(error.message);
  await note(id, who, payload.due_on ? `Planned "${a.title}" for ${day}` : `Took "${a.title}" back to today`);
  redirect(back(form, `${link(id)}#actions`));
}

/**
 * "Tell the agents" on Today: a question about the desk, a standing order, or a task for one deal. Maia, the
 * general manager, answers it on the run this starts (bizbot/broker/manager.py); the receipt shows on Today straight away.
 */
export async function askDesk(form: FormData): Promise<void> {
  const who = await requireUser();
  const text = String(form.get("text") || "");
  const { data } = await db().from("settings").select("value").eq("key", "desk_asks").maybeSingle();
  // Where he is, for "this one". Only a page we know and a business that exists: it ends up in Maia's instructions.
  const page = PAGES[String(form.get("page") || "")], id = String(form.get("business") || "");
  const { data: business } = id ? await db().from("businesses").select("id").eq("id", id).maybeSingle() : { data: null };
  const list = addAsk(parseAsks(data?.value), text, who, new Date(), page ? { page, ...(business ? { business: business.id } : {}) } : undefined);
  const { error } = await db().from("settings").upsert({ key: "desk_asks", value: JSON.stringify(list), updated_by: who, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  await startWorkflow("agent-replies.yml");
  revalidatePath("/", "layout"); // he stays where he is, and the new message is in the chat
}

async function devTasks(): Promise<{ id: string; status: string; [k: string]: unknown }[]> {
  const { data } = await db().from("settings").select("value").eq("key", "dev_tasks").maybeSingle();
  try { return JSON.parse(data?.value ?? "[]"); } catch { return []; }
}

async function saveDevTasks(tasks: unknown[], who: string): Promise<void> {
  await db().from("settings").upsert({ key: "dev_tasks", value: JSON.stringify(tasks), updated_at: new Date().toISOString(), updated_by: who });
}

/** Chen's button: the coder agent tries a dev task on GitHub and opens a pull request (it never merges). */
export async function letCoderTry(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  const tasks = await devTasks();
  const task = tasks.find((t) => t.id === id);
  if (!task) redirect("/agent");
  const started = await startWorkflow("coder.yml", { task: id });
  if (started.started) {
    Object.assign(task!, { status: "coding", coder_at: new Date().toISOString(), coder_by: who });
    await saveDevTasks(tasks, who);
    await logEvent("action", `Started the coder agent on dev task ${id}`, String(task!.title ?? ""), who, "/agent");
  } else {
    await logEvent("problem", "The coder agent couldn't start", started.problem ?? "GITHUB_DISPATCH_TOKEN isn't set on Vercel", who, "/agent");
  }
  redirect("/agent#health");
}

export async function dropDevTask(form: FormData): Promise<void> {
  const who = await requireUser();
  const id = String(form.get("id") || "");
  const tasks = await devTasks();
  const task = tasks.find((t) => t.id === id);
  if (task) {
    task.status = "dropped";
    await saveDevTasks(tasks, who);
    await logEvent("action", `Closed dev task ${id}`, String(task.title ?? ""), who, "/agent");
  }
  redirect("/agent#health");
}

/** Whether Maia may start the coder herself on a new dev task (one at a time, at most every 12 hours). */
export async function setCoder(form: FormData): Promise<void> {
  const who = await requireUser();
  const on = form.get("on") === "on" ? "on" : "off";
  await db().from("settings").upsert({ key: "coder", value: on, updated_at: new Date().toISOString(), updated_by: who });
  await logEvent("action", on === "on" ? "Let Maia start the coder agent on her own" : "Stopped Maia starting the coder agent", null, who, "/agent");
  redirect("/agent#health");
}

/**
 * Tom or Chen away (17 Dec): while Tom is away the agents start nothing new in his name (no first enquiries, no
 * follow-ups, no morning email) and pick it all up when he's back; reading, filing and tracking go on as always.
 * Days in Perth, both included. "Both" saves one spell for each.
 */
export async function setAway(form: FormData): Promise<void> {
  const who = await requireUser();
  const person = String(form.get("who") || "");
  const from = String(form.get("from") || "");
  const until = String(form.get("until") || "");
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!["Tom", "Chen", "Both"].includes(person) || !day.test(from) || !day.test(until) || until < from) redirect("/#away");
  const { data } = await db().from("settings").select("value").eq("key", "away").maybeSingle();
  let spells: { who: string; from: string; until: string; by?: string }[] = [];
  try { spells = JSON.parse(String(data?.value ?? "[]")); } catch { spells = []; }
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });
  const people = person === "Both" ? ["Tom", "Chen"] : [person];
  spells = [...(Array.isArray(spells) ? spells : []).filter((s) => s.until >= today), ...people.map((p) => ({ who: p, from, until, by: who }))];
  await db().from("settings").upsert({ key: "away", value: JSON.stringify(spells), updated_at: new Date().toISOString(), updated_by: who });
  await logEvent("action", `${people.join(" and ")} away ${from} to ${until}`, null, who, "/");
  redirect("/#away");
}

/** Back early, or a spell typed wrong: it goes, and the held work starts on the agents' next run. */
export async function removeAway(form: FormData): Promise<void> {
  const who = await requireUser();
  const { data } = await db().from("settings").select("value").eq("key", "away").maybeSingle();
  let spells: { who: string; from: string; until: string }[] = [];
  try { spells = JSON.parse(String(data?.value ?? "[]")); } catch { spells = []; }
  const gone = Number(form.get("index"));
  const kept = (Array.isArray(spells) ? spells : []).filter((_, i) => i !== gone);
  await db().from("settings").upsert({ key: "away", value: JSON.stringify(kept), updated_at: new Date().toISOString(), updated_by: who });
  await logEvent("action", "Removed an away spell", null, who, "/");
  redirect("/#away");
}
