import { db } from "./db";
import { acquisitionsId, forgetFolders } from "./drive";
import { createFolder } from "./google";
import { logEvent } from "./log";
import { startWorkflow } from "./github";

/**
 * The deal's Drive folder, made in Acquisitions by the agent when there's none yet, so a broker's documents always have
 * somewhere to go, or for Tom's own (who) when he drops a file. Null when it can't be made (Drive not connected); the reason is logged.
 */
export async function ensureFolder(businessId: string, who?: string): Promise<string | null> {
  const { data: t } = await db().from("tracking").select("drive_folder_id, display_name").eq("business_id", businessId).maybeSingle();
  if (t?.drive_folder_id) return t.drive_folder_id;
  const { data: b } = await db().from("businesses").select("name").eq("id", businessId).maybeSingle();
  const name = (t?.display_name || b?.name || businessId).replace(/[\\/]+/g, "-").slice(0, 100).trim();
  try {
    const root = await acquisitionsId();
    if (!root) throw new Error("The Acquisitions folder isn't shared with the website.");
    const folder = await createFolder(root, name);
    forgetFolders();
    await db().from("tracking").upsert({ business_id: businessId, drive_folder_id: folder, updated_at: new Date().toISOString() });
    await db().from("activity").insert({ business_id: businessId, who: who ?? "Agent", text: who ? `Made the Drive folder ${name}` : `Made the Drive folder ${name} for the broker's documents` });
    return folder;
  } catch (e) {
    await logEvent("problem", who ? "Couldn't make a Drive folder" : "The agent couldn't make a Drive folder for a broker's documents", (e as Error).message, who ?? "Agent", `/b/${businessId}`);
    return null;
  }
}

/** New files in a deal's folder: ask the document reader to read them now (it starts the GitHub run straight away). */
export async function readSoon(businessId: string, who: string): Promise<void> {
  await db().from("read_requests").upsert({ business_id: businessId, requested_by: who, requested_at: new Date().toISOString() });
  const started = await startWorkflow("agent-replies.yml");
  if (started.problem) await logEvent("error", `Couldn't start the document reader: ${started.problem}`, businessId, who, `/b/${businessId}`);
}
