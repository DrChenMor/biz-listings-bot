import { saveFlipbook } from "@/lib/actions";
import { db, Tracking, when } from "@/lib/db";
import { Flipbook, flipbookStatus, pending } from "@/lib/flipbook";
import { canStartBot } from "@/lib/github";
import { connection } from "@/lib/google";
import { RefreshWhile } from "./refresh-while";

/** What the page says after a link is pasted (the ?flipbook= the action sends back). */
const NOTES: Record<string, { text: string; warn?: boolean }> = {
  started: { text: "Got it. The bot has started, and the PDF should be in the Drive folder in a few minutes." },
  queued: { text: "Got it. The bot checks for new links every 15 minutes, then puts the PDF in the Drive folder." },
  already: { text: "That book is already on its way." },
  badlink: { text: "That isn't a link to a FlipHTML5 book. Copy the address from the book's page, like https://online.fliphtml5.com/abcd/efgh/", warn: true },
  notbook: { text: "FlipHTML5 didn't open that book. Check that the link opens the book in your browser, then try again.", warn: true },
  nofolder: { text: "Link this business to its Drive folder first.", warn: true },
  disconnected: { text: "Google Drive is disconnected, so nothing was saved. Reconnect it on the Sources page, then try again.", warn: true },
  drivefailed: { text: "Google Drive didn't take it. Try again in a minute.", warn: true },
};

const TONES = { wait: "tag", ok: "tag drop", warn: "pill r-private" } as const;

/** Paste a broker's FlipHTML5 link; a PDF of every page goes into the business's Drive folder. */
export async function FlipbookCard({ id, tracking, result }: { id: string; tracking: Tracking | null; result?: string }) {
  if (!tracking) return null;
  // Before the flipbooks table exists this reads nothing, and the card still shows.
  const { data } = await db().from("flipbooks").select("*").eq("business_id", id).order("asked_at", { ascending: false }).limit(5);
  const rows = (data ?? []) as Flipbook[];
  const connected = Boolean(await connection());
  const ready = Boolean(tracking.drive_folder_id) && connected;
  if (!tracking.drive_folder_id && !rows.length) return null;
  const now = new Date();
  const note = NOTES[result ?? ""];

  return (
    <section className="card" id="flipbook"><h2>FlipHTML5 report</h2>
      {note ? <p className={note.warn ? "note warn" : "note"} role="status">{note.text}</p> : null}
      {ready ? (
        <>
          <form action={saveFlipbook} className="actions folderrow">
            <input type="hidden" name="id" value={id} />
            <input className="input" name="link" inputMode="url" required autoComplete="off" placeholder="https://online.fliphtml5.com/…"
              aria-label="Link to the FlipHTML5 book" style={{ flex: "1 1 240px" }} />
            <button type="submit" className="btn">Save as PDF</button>
          </form>
          <p className="lsub">
            Paste a broker&apos;s flipbook link, even one with downloading switched off. A PDF of every page goes into the Drive
            folder {canStartBot() ? "in a few minutes" : "within about 20 minutes"}.
          </p>
        </>
      ) : (
        <p className="lsub">{tracking.drive_folder_id ? "Connect Google Drive on the Sources page to save FlipHTML5 reports here." : "Link this business to its Drive folder to save FlipHTML5 reports into it."}</p>
      )}
      {rows.map((row) => {
        const status = flipbookStatus(row, now);
        return (
          <div className="item" key={row.id}>
            <span className="ltitle">
              {row.drive_file_id
                ? <a href={`https://drive.google.com/file/d/${encodeURIComponent(row.drive_file_id)}/view`} target="_blank" rel="noreferrer">{row.file_name}</a>
                : row.file_name}
            </span>
            <span className="lsub">
              <span className={TONES[status.tone]}>{status.text}</span> Asked {when(row.asked_at)}{row.asked_by ? ` by ${row.asked_by}` : ""}.
            </span>
            {row.status === "done" && row.drive_file_id ? (
              <a className="qbtn" href={`https://drive.google.com/uc?export=download&id=${encodeURIComponent(row.drive_file_id)}`}
                target="_blank" rel="noreferrer">Download PDF</a>
            ) : null}
            {status.tone === "warn" && ready ? (
              <form action={saveFlipbook}>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="link" value={row.link} />
                <button type="submit" className="plain dark">Try again</button>
              </form>
            ) : null}
          </div>
        );
      })}
      {rows.some(pending) ? <RefreshWhile seconds={30} /> : null}
    </section>
  );
}
