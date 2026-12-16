/**
 * Margaret, the inbox agent: one job, looking after each broker email once it's on the desk. Every 5 minutes (the Gmail
 * copier's call is its heartbeat) it takes a few emails and, for each one:
 *  1. Files its attachments into the deal's Drive folder, making the folder first if the deal has none (the copier
 *     only saves files when a folder already exists), and hands them to the document reader.
 *  2. Once the reply reader has read it, tidies Gmail: the thread gets the deal's "Deal desk/<name>" label, and if
 *     nothing on the desk waits on Tom it moves out of the inbox (a new email brings it back). If something waits on
 *     Tom it stays in the inbox, labelled "Deal desk/Needs you".
 * Every step is written as a step of the email's story (activity.story = mail:<gmail id>), so the deal page shows it.
 * No AI: rules only. It works as Tom, through his Google connection.
 */
import { db, nameOf } from "./db";
import { acquisitionsId, forgetFolders } from "./drive";
import { createFolder, renameFile, grantedScopes, labelId, labelThread, mailFiles, namesIn, saveMailFile, threadState, DriveDisconnected } from "./google";
import { logEvent, logRun } from "./log";
import { gmailMove, InboxPlan, isDocument, namesOtherListing } from "./inbox-rules";
import { startWorkflow } from "./github";

const EVERY_MINUTES = 4;
const PER_RUN = 6;
const FILE_DAYS = 14;               // emails this recent get their files filed
const MAX_FILE_BYTES = 25_000_000;  // bigger files stay in Gmail, with a note

type Mail = {
  gmail_id: string; business_id: string; thread_id: string | null; sender: string | null; subject: string | null;
  attachments: string[] | null; sent_at: string | null; saved_at: string; checked: string | null;
  filed_at: string | null; gmail_done: string | null; plan: InboxPlan;
};

const story = (m: Mail) => `mail:${m.gmail_id}`;
export function mailTitle(m: { sender: string | null; attachments: string[] | null }): string {
  const who = (m.sender ?? "").replace(/\s*<.*/, "").replace(/"/g, "").trim() || "the broker";
  const n = (m.attachments ?? []).length;
  return `Email from ${who}${n ? `, ${n} file${n === 1 ? "" : "s"}` : ""}`;
}

async function step(m: Mail, text: string, state: "done" | "working" | "waiting" | "stuck" = "done"): Promise<void> {
  await db().from("activity").insert({ business_id: m.business_id, who: "Agent", agent: "Margaret", text,
    story: story(m), story_title: mailTitle(m), state });
}

/** Runs at most every few minutes, however often it's called; the time is claimed in settings. */
export async function runInboxAgentIfDue(): Promise<void> {
  const { data } = await db().from("settings").select("value").eq("key", "inbox_agent_at").maybeSingle();
  if (data && Date.now() - Date.parse(data.value) < EVERY_MINUTES * 60_000) return;
  const now = new Date().toISOString();
  const claim = data
    ? await db().from("settings").update({ value: now, updated_at: now, updated_by: "Margaret" }).eq("key", "inbox_agent_at").eq("value", data.value).select("key")
    : await db().from("settings").insert({ key: "inbox_agent_at", value: now, updated_by: "Margaret" }).select("key");
  if (claim.error || !claim.data?.length) return;
  try {
    const done = await runInboxAgent();
    // Her 5-minute heartbeat is inbox_agent_at; a run that did something is in the run log too.
    if (done.filed || done.tidied) await logRun("Margaret", `filed ${done.filed} emails on their deals and tidied ${done.tidied} in Gmail.`);
  } catch (e) {
    if (!(e instanceof DriveDisconnected)) {
      await logEvent("problem", "Margaret (the inbox agent) stopped", e instanceof Error ? e.message : String(e), "Margaret");
      await logRun("Margaret", "broke this run (filing and Gmail)", false, e instanceof Error ? e.name : "Error");
    }
    // A setup problem (the Gmail API switched off) is the same every run: it pauses an hour and says so in the corner box.
    if (isSetupProblem(e)) {
      const now = new Date().toISOString();
      await db().from("settings").upsert([
        { key: "inbox_agent_at", value: new Date(Date.now() + 56 * 60_000).toISOString(), updated_by: "Margaret" },
        { key: "inbox_agent_problem", value: e instanceof Error ? e.message.slice(0, 300) : String(e), updated_at: now, updated_by: "Margaret" },
      ]);
    }
    return;
  }
  await db().from("settings").delete().eq("key", "inbox_agent_problem");
}

/** `only` limits it to one deal (for a test on a throwaway deal). */
export async function runInboxAgent(only?: string): Promise<{ filed: number; tidied: number }> {
  const scopes = await grantedScopes();
  if (!scopes.includes("auth/drive")) return { filed: 0, tidied: 0 };
  const canTidy = scopes.includes("gmail.modify");
  // Gmail is tidied only for email that arrived after the agent started, never Tom's whole history.
  const since = await startedAt();
  const fileFrom = new Date(Date.now() - FILE_DAYS * 86_400_000).toISOString();

  const cols = "gmail_id, business_id, thread_id, sender, subject, attachments, sent_at, saved_at, checked, filed_at, gmail_done, plan";
  const ids = only ? [only] : null;
  let fileQ = db().from("mail").select(cols).eq("incoming", true).is("filed_at", null).gte("sent_at", fileFrom);
  if (ids) fileQ = fileQ.in("business_id", ids);
  const { data: toFile } = await fileQ.order("sent_at").limit(PER_RUN);
  let tidyQ = db().from("mail").select(cols).eq("incoming", true).is("gmail_done", null).not("filed_at", "is", null).gte("saved_at", since);
  if (ids) tidyQ = tidyQ.in("business_id", ids);
  const { data: toTidy } = canTidy ? await tidyQ.order("sent_at").limit(PER_RUN) : { data: [] };

  let filed = 0, tidied = 0;
  const deals = await dealsFor([...(toFile ?? []), ...(toTidy ?? [])] as Mail[]);
  const wake = new Set<string>();
  for (const m of (toFile ?? []) as Mail[]) {
    const deal = deals.get(m.business_id);
    if (await file(m, deal, wake)) filed++;
  }
  for (const m of (toTidy ?? []) as Mail[]) {
    if (await tidy(m, deals.get(m.business_id))) tidied++;
  }
  if (canTidy && !only) await noticeReturns();
  if (!only) await renameFolders();
  if (wake.size && !only) await startWorkflow("agent-replies.yml"); // the document reader runs in the same workflow
  return { filed, tidied };
}

type Deal = { id: string; name: string; listing: string; folder: string | null; archived: boolean; tracked: boolean };

/**
 * The document reader named a deal from its documents but can only read Drive: the folder is renamed here, through
 * Tom's Google connection, so the Drive folder and the desk say the same name.
 */
async function renameFolders(): Promise<void> {
  const { data } = await db().from("settings").select("value").eq("key", "folder_renames").maybeSingle();
  let ids: string[] = [];
  try { ids = (JSON.parse(String(data?.value ?? "[]")) as unknown[]).filter((x): x is string => typeof x === "string" && x.includes(":")); } catch { ids = []; }
  if (!ids.length) return;
  const { data: rows } = await db().from("tracking").select("business_id, display_name, drive_folder_id").in("business_id", ids);
  for (const t of rows ?? []) {
    if (!t.drive_folder_id || !t.display_name) continue;
    try {
      await renameFile(t.drive_folder_id, t.display_name.replace(/[\\/]+/g, "-").slice(0, 100).trim());
      await db().from("activity").insert({ business_id: t.business_id, who: "Agent", agent: "Margaret", text: `Renamed the Drive folder to "${t.display_name}"` });
    } catch (e) {
      if (e instanceof DriveDisconnected || isSetupProblem(e)) throw e;
    }
  }
  await db().from("settings").update({ value: "[]" }).eq("key", "folder_renames");
  forgetFolders();
}

async function dealsFor(mails: Mail[]): Promise<Map<string, Deal>> {
  const ids = [...new Set(mails.map((m) => m.business_id))];
  if (!ids.length) return new Map();
  const [{ data: bs }, { data: ts }] = await Promise.all([
    db().from("businesses").select("id, name").in("id", ids),
    db().from("tracking").select("business_id, display_name, drive_folder_id, archived_at").in("business_id", ids),
  ]);
  const t = new Map((ts ?? []).map((r) => [r.business_id, r]));
  return new Map((bs ?? []).map((b) => {
    const tr = t.get(b.id);
    return [b.id, { id: b.id, name: nameOf(b, tr), listing: b.name, folder: tr?.drive_folder_id ?? null, archived: Boolean(tr?.archived_at), tracked: Boolean(tr) }];
  }));
}

/** Step 1: the email's files into the deal's Drive folder. True when it did something worth counting. */
async function file(m: Mail, deal: Deal | undefined, wake: Set<string>): Promise<boolean> {
  const done = (fields: Record<string, unknown> = {}) =>
    db().from("mail").update({ filed_at: new Date().toISOString(), ...fields }).eq("gmail_id", m.gmail_id).eq("business_id", m.business_id);
  const names = m.attachments ?? [];
  // Not a deal on the desk, set aside, about another business, or nothing attached: nothing to file.
  if (!deal?.tracked || deal.archived || m.checked === "other" || m.checked === "none" || !names.length) {
    await done({ files_saved: 0 });
    return false;
  }
  // Files go in a folder only once the mail sorter is sure the email is this deal's (Tom's note, 16 Dec: one Bonza
  // email's files went into three deals' folders). Until then it waits; Tom's answer to "which deal?" settles it.
  if (!m.checked || m.checked === "unsure") return false;
  try {
    // Read the email's files first: if Gmail can't be read, no folder is made for nothing.
    // Only the deal's documents: not calendar invites, and not the small logos in email signatures.
    const all = (await mailFiles(m.gmail_id)).filter((f) => isDocument(f.name, f.type, f.size));
    const elsewhere = all.filter((f) => namesOtherListing(f.name, `${deal.id} ${deal.listing} ${deal.name}`));
    const attached = all.filter((f) => !elsewhere.includes(f));
    if (elsewhere.length) {
      await step(m, `Left ${elsewhere.map((f) => f.name).join(", ")} out of this deal's folder: ${elsewhere.length === 1 ? "it names" : "they name"} another listing's number`, "done");
    }
    if (!attached.length) { await done({ files_saved: 0 }); return false; }
    let folder = deal.folder;
    if (!folder) {
      const root = await acquisitionsId();
      if (!root) { await done({ files_saved: 0 }); return false; }
      folder = await createFolder(root, deal.name.replace(/[\\/]+/g, "-").slice(0, 100).trim());
      forgetFolders();
      await db().from("tracking").update({ drive_folder_id: folder }).eq("business_id", deal.id);
      deal.folder = folder;
      await step(m, `Made a Drive folder for this deal, "${deal.name}", to keep the files in`);
    }
    const there = await namesIn(folder);
    let saved = 0;
    const tooBig: string[] = [];
    for (const f of attached) {
      if (there.has(f.name)) continue;
      if (f.size > MAX_FILE_BYTES) { tooBig.push(f.name); continue; }
      await saveMailFile(m.gmail_id, f, folder);
      there.add(f.name);
      saved++;
    }
    const inFolder = attached.filter((f) => there.has(f.name)).length;
    await step(m, saved
      ? `Saved ${saved} file${saved === 1 ? "" : "s"} into the Drive folder${inFolder > saved ? ` (${inFolder - saved} already there)` : ""}`
      : `The ${inFolder === 1 ? "file is" : `${inFolder} files are`} in the Drive folder`);
    if (tooBig.length) await step(m, `Left ${tooBig.join(", ")} in Gmail: too big to copy. Drag it into the folder if it matters`, "waiting");
    if (inFolder) {
      await db().from("read_requests").upsert({ business_id: deal.id, requested_by: "Margaret", requested_at: new Date().toISOString(), story: story(m) });
      await step(m, "Handed them to the document reader (within 30 minutes)", "working");
      wake.add(deal.id);
    }
    await done({ files_saved: saved });
    return true;
  } catch (e) {
    if (e instanceof DriveDisconnected || isSetupProblem(e)) throw e;
    await step(m, `Couldn't file the attachments: ${e instanceof Error ? e.message : String(e)}. It tries again in a few minutes`, "stuck");
    return false;
  }
}

/** Step 2: Gmail. Labelled under the deal; out of the inbox when nothing waits on Tom. */
async function tidy(m: Mail, deal: Deal | undefined): Promise<boolean> {
  const mark = (gmail_done: string) => db().from("mail").update({ gmail_done }).eq("gmail_id", m.gmail_id).eq("business_id", m.business_id);
  if (!m.thread_id || !deal?.tracked || m.checked === "other" || m.checked === "none") { await mark("skipped"); return false; }
  const after = m.sent_at ?? m.saved_at;
  const [{ data: asks }, { data: drafts }] = await Promise.all([
    db().from("actions").select("id").eq("business_id", m.business_id).eq("status", "open").gte("created_at", after).limit(1),
    db().from("drafts").select("id").eq("business_id", m.business_id).eq("status", "proposed").gte("made_at", after).limit(1),
  ]);
  // The secretary (bizbot/broker/secretary.py) decides; anything on the desk waiting on Tom keeps it in front of him.
  const move = gmailMove({ plan: m.plan, checked: m.checked, asks: asks?.length ?? 0, drafts: drafts?.length ?? 0,
    hoursSince: (Date.now() - Date.parse(m.saved_at)) / 3_600_000 });
  if (move === "wait") return false;
  if (move === "skip") { await mark("skipped"); return false; }
  const needsTom = move === "keep";
  try {
    const dealLabel = await labelId(`Deal desk/${deal.name.replace(/[\\/]+/g, "-").slice(0, 60)}`);
    if (needsTom) {
      await labelThread(m.thread_id, [dealLabel, await labelId("Deal desk/Needs you")]);
      await mark("kept");
      await step(m, `Labelled it "Deal desk/${deal.name}" and left it in your inbox: something on the desk waits on you`, "waiting");
    } else {
      await labelThread(m.thread_id, [dealLabel], ["INBOX"]);
      await mark("moved");
      await step(m, `Done with it: moved it out of your inbox into "Deal desk/${deal.name}"`);
    }
    return true;
  } catch (e) {
    await step(m, `Couldn't label it in Gmail: ${e instanceof Error ? e.message : String(e)}`, "stuck");
    await mark("failed");
    return false;
  }
}

/**
 * Learning from what Tom does: an email it moved out of the inbox that Tom put back (no newer email in the thread) was
 * the wrong call. That becomes a lesson the secretary reads before its next decision, and a step in the email's story.
 */
async function noticeReturns(): Promise<void> {
  const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data } = await db().from("mail").select("gmail_id, business_id, thread_id, sender, subject, attachments, plan")
    .eq("gmail_done", "moved").gte("saved_at", week).order("saved_at", { ascending: false }).limit(8);
  for (const m of (data ?? []) as Mail[]) {
    if (!m.thread_id) continue;
    try {
      const t = await threadState(m.thread_id);
      if (!t.inInbox || t.lastId !== m.gmail_id) continue; // still out, or a newer email brought it back
      await db().from("mail").update({ gmail_done: "returned" }).eq("gmail_id", m.gmail_id).eq("business_id", m.business_id);
      await db().from("agent_lessons").insert({ business_id: m.business_id, kind: "Margaret", answer: "no", decided_by: "Tom",
        question: `Moved "${m.subject ?? "an email"}" from ${(m.sender ?? "").replace(/\s*<.*/, "")} out of the inbox (${m.plan?.about ?? "no plan"})`,
        note: "Tom put it back in his inbox: he wanted to see it" });
      await step(m, "You put it back in your inbox, so I'll keep emails like this in front of you");
    } catch { /* checked again next run */ }
  }
}

/** Google refusing the whole kind of call (an API switched off, a permission missing): no email will get further. */
export function isSetupProblem(e: unknown): boolean {
  return /\b403\b.*(has not been used|is disabled|insufficient|PERMISSION_DENIED)/i.test(e instanceof Error ? e.message : String(e));
}

async function startedAt(): Promise<string> {
  const { data } = await db().from("settings").select("value").eq("key", "inbox_agent_since").maybeSingle();
  if (data?.value) return data.value;
  const now = new Date().toISOString();
  await db().from("settings").insert({ key: "inbox_agent_since", value: now, updated_by: "Margaret" });
  return now;
}
