import { db, link } from "./db";
import { ensureFolder } from "./deal-folder";
import { bookDetails, BookDetails, bookFromLink, configLink, flipbookStatus, pdfName } from "./flipbook";
import { startFlipbookBot } from "./github";
import { DriveDisconnected, startUpload } from "./google";
import { logEvent } from "./log";

export type FlipbookResult = "started" | "queued" | "already" | "badlink" | "notbook" | "nofolder" | "disconnected" | "drivefailed";

/**
 * A FlipHTML5 book as a PDF in the deal's Drive folder: checks the link, starts the upload into the folder as Tom, and
 * queues it for the flipbook bot on GitHub, which makes the PDF from the book's pages. Used by Tom's box on the deal
 * page and by the agent when a broker's link turns out to be a flipbook it can't download (makeFolder).
 */
export async function queueFlipbook(id: string, pasted: string, who: string, makeFolder = false): Promise<FlipbookResult> {
  const book = bookFromLink(pasted);
  if (!book) return "badlink";
  const { data: tracked } = await db().from("tracking").select("drive_folder_id").eq("business_id", id).maybeSingle();
  const folder = tracked?.drive_folder_id ?? (makeFolder ? await ensureFolder(id) : null);
  if (!folder) return "nofolder";
  // The same book still on its way: don't make it twice. One that seems stuck can be tried again.
  const { data: waiting } = await db().from("flipbooks").select("status, problem, page_count, pages_saved, asked_at, started_at")
    .eq("business_id", id).eq("book", book).in("status", ["queued", "working", "done"]);
  if ((waiting ?? []).some((row) => row.status === "done" || flipbookStatus(row, new Date()).tone === "wait")) return "already";
  let details: BookDetails | null = null;
  try {
    const response = await fetch(configLink(book), { cache: "no-store", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "Mozilla/5.0" } });
    details = response.ok ? bookDetails(await response.text()) : null;
  } catch {
    details = null;
  }
  if (!details) return "notbook";
  const fileName = pdfName(details.title, book);
  let uploadUrl = "";
  try {
    uploadUrl = await startUpload(folder, fileName, "application/pdf");
  } catch (e) {
    await logEvent("problem", "Couldn't start the Drive upload for a FlipHTML5 PDF", e instanceof Error ? e.message : String(e), who, link(id));
    return e instanceof DriveDisconnected ? "disconnected" : "drivefailed";
  }
  const { error } = await db().from("flipbooks").insert({
    business_id: id, link: pasted.slice(0, 500), book, title: details.title, page_count: details.pageCount,
    file_name: fileName, upload_url: uploadUrl, asked_by: who,
  });
  if (error) throw new Error(error.message);
  await db().from("activity").insert({ business_id: id, who, text: `Asked for ${fileName} from FlipHTML5 as a PDF`.slice(0, 300) });
  const bot = await startFlipbookBot();
  if (bot.problem) await logEvent("problem", "Couldn't start the FlipHTML5 bot on GitHub", bot.problem, who, link(id));
  return bot.started ? "started" : "queued";
}
