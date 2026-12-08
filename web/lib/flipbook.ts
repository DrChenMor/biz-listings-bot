/**
 * FlipHTML5 reports saved as PDFs. Brokers share some sale reports as FlipHTML5 flipbooks with downloading switched
 * off. Someone pastes the link on a business's page; the website checks it, starts an upload into the business's
 * Drive folder and queues it in the flipbooks table. The bot on GitHub (bizbot/flipbook.py) makes the PDF and sends
 * it there. Pure helpers with no imports, so the tests need nothing else.
 */

export type FlipbookStatus = "queued" | "working" | "done" | "failed";

export type Flipbook = {
  id: number; business_id: string; link: string; book: string; title: string | null; page_count: number | null;
  file_name: string; status: FlipbookStatus; problem: string | null; pages_saved: number | null; drive_file_id: string | null;
  asked_by: string | null; asked_at: string; started_at: string | null; finished_at: string | null;
};

export type BookDetails = { title: string; pageCount: number | null };

const HOSTS = new Set(["online.fliphtml5.com", "fliphtml5.com", "www.fliphtml5.com"]);
const PART = /^[A-Za-z0-9_-]{1,64}$/;
/** fliphtml5.com's own pages, which look like user/book links but aren't books. */
const NOT_USERS = new Set(["bookcase", "explore", "blog", "homepage", "help", "support", "templates", "features", "pricing", "learning-center"]);

/** "user/book" from a FlipHTML5 link as people paste it, or null when it isn't a link to one book. */
export function bookFromLink(text: string): string | null {
  const raw = text.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || !HOSTS.has(url.hostname.toLowerCase())) return null;
  const [user, book] = url.pathname.split("/").filter(Boolean);
  if (!user || !book || !PART.test(user) || !PART.test(book) || NOT_USERS.has(user.toLowerCase())) return null;
  return `${user}/${book}`;
}

/** Where the book's details are: plain JSON in a script, readable without the book's reader. */
export function configLink(book: string): string {
  return `https://online.fliphtml5.com/${book}/javascript/config.js`;
}

/** The title and page count from a book's config.js, or null when the text isn't one. */
export function bookDetails(configText: string): BookDetails | null {
  const start = configText.indexOf("{"), end = configText.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let meta: { title?: unknown; pageCount?: unknown } | undefined;
  try {
    meta = JSON.parse(configText.slice(start, end + 1))?.meta;
  } catch {
    return null;
  }
  if (!meta || typeof meta.title !== "string") return null;
  const count = Number(meta.pageCount);
  return { title: meta.title.replace(/\s+/g, " ").trim(), pageCount: Number.isInteger(count) && count > 0 ? count : null };
}

/** The PDF's name in Drive: the book's title, without the characters Drive and computers dislike in a file name. */
export function pdfName(title: string | null | undefined, book: string): string {
  const clean = (title ?? "")
    .replace(/[\\/]+/g, "-").replace(/:/g, " - ").replace(/["<>?*|\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ").trim().slice(0, 150).trim();
  return `${clean || `FlipHTML5 ${book.replace("/", " ")}`}.pdf`;
}

const MINUTE = 60_000;

/** What the business's page says about one PDF. */
export function flipbookStatus(
  row: { status: FlipbookStatus; problem: string | null; page_count: number | null; pages_saved: number | null; asked_at: string; started_at: string | null },
  now: Date,
): { text: string; tone: "wait" | "ok" | "warn" } {
  const since = (time: string | null) => (time ? now.getTime() - new Date(time).getTime() : 0);
  if (row.status === "done") {
    const n = row.pages_saved ?? 0;
    return { text: `Saved in the Drive folder, ${n} ${n === 1 ? "page" : "pages"}`, tone: "ok" };
  }
  if (row.status === "failed") return { text: row.problem ? `Didn't work: ${row.problem}` : "Didn't work. Try again.", tone: "warn" };
  if (row.status === "working") {
    if (since(row.started_at) > 40 * MINUTE) return { text: "The bot stopped part way. Try again.", tone: "warn" };
    return { text: row.page_count ? `Making the PDF of ${row.page_count} pages` : "Making the PDF", tone: "wait" };
  }
  if (since(row.asked_at) > 3 * 60 * MINUTE) {
    return { text: "The bot hasn't picked this up. Check the FlipHTML5 run on GitHub, or try again.", tone: "warn" };
  }
  if (since(row.asked_at) > 30 * MINUTE) return { text: "Still waiting for the bot. It checks for new links every 15 minutes", tone: "wait" };
  return { text: "Waiting for the bot to start", tone: "wait" };
}

/** Still on its way: the page keeps checking. */
export function pending(row: { status: FlipbookStatus }): boolean {
  return row.status === "queued" || row.status === "working";
}
