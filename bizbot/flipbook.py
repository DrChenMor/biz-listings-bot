"""FlipHTML5 reports as PDFs in a business's Drive folder.

Brokers share some sale reports as FlipHTML5 flipbooks with downloading switched off. Someone pastes the link on the
business's page in the Deal desk; the website checks it, starts an upload into the business's Drive folder (as Tom)
and queues it in the flipbooks table. This picks it up on GitHub: it reads the book's list of page pictures, downloads
each one, joins them into one PDF and sends it to that upload address. It never holds a Google sign-in.

Most books keep their page list scrambled in config.js, and the book's own reader unscrambles it in the browser. So
for those this opens the book in a headless Chromium and reads the list the reader made, the way Chen's
FlipHTML5-Downloader does (github.com/mehmetabak/FlipHTML5-Downloader, MIT licence).

The repository is public, and so are its run logs: nothing here logs a book's title or link, only job numbers.
"""
import io
import json
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import httpx

log = logging.getLogger(__name__)

SITE = "https://online.fliphtml5.com"
BOOK = re.compile(r"^[A-Za-z0-9_-]{1,64}/[A-Za-z0-9_-]{1,64}$")
PAGE_WIDTH = 595.32  # A4's width in points, for a book that doesn't say its own
AT_ONCE = 3  # books per run
STUCK = timedelta(minutes=40)  # a job "working" this long was left by a run that crashed
WORKERS = 6
BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


class FlipbookError(Exception):
    """A problem in words, shown on the business's page."""


# --- The page list ---------------------------------------------------------------------------------------------------

def book_link(book: str) -> str:
    return f"{SITE}/{book}/"


def read_config(text: str) -> dict:
    """The htmlConfig object in a book's javascript/config.js."""
    start, end = text.find("{"), text.rfind("}")
    try:
        return json.loads(text[start:end + 1]) if 0 <= start < end else {}
    except ValueError:
        return {}


def page_paths(entries) -> list[str]:
    """Each page's picture, in the book's order: a path inside the book, or a full address on fliphtml5.com."""
    if not isinstance(entries, list):
        return []
    paths: list[str] = []
    for entry in entries:
        value = entry.get("n", entry.get("name")) if isinstance(entry, dict) else entry
        if isinstance(value, list):
            value = value[0] if value else None
        path = clean_path(value) if isinstance(value, str) else None
        if path and path not in paths:
            paths.append(path)
    return paths


def clean_path(value: str) -> str | None:
    parts = urlsplit(value.strip())
    if parts.scheme or parts.netloc:
        host = (parts.hostname or "").lower()
        if parts.scheme not in ("http", "https") or not (host == "fliphtml5.com" or host.endswith(".fliphtml5.com")):
            return None
        return f"https://{host}{parts.path}"
    segments = [s for s in parts.path.split("/") if s and s != "."]
    if not segments or ".." in segments:
        return None
    return "/".join(segments) if len(segments) > 1 else f"files/large/{segments[0]}"


def page_urls(book: str, path: str) -> list[str]:
    """Where a page's picture may be: its own address first, then the other sizes and formats FlipHTML5 keeps."""
    if path.startswith("https://"):
        return [path]
    stem = path.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    urls = [f"{SITE}/{book}/{path}"]
    for folder in ("large", "thumb"):
        for ext in ("webp", "jpg", "png"):
            url = f"{SITE}/{book}/files/{folder}/{stem}.{ext}"
            if url not in urls:
                urls.append(url)
    return urls


# Catches the page list as the reader unscrambles it, in case a newer reader stops keeping it in window.fliphtml5_pages.
CATCH_LIST = """
window.__dealDeskPages = null;
const parse = JSON.parse;
JSON.parse = function (text, reviver) {
  const value = parse(text, reviver);
  try {
    const first = Array.isArray(value) ? value[0] : null;
    if (first && /\\.(webp|jpe?g|png)/i.test(JSON.stringify(first))) window.__dealDeskPages = value;
  } catch (e) {}
  return value;
};
"""
LIST_READY = "() => (Array.isArray(window.fliphtml5_pages) && window.fliphtml5_pages.length > 0) || Boolean(window.__dealDeskPages)"


def read_in_browser(book: str) -> list:
    """The book's page list, unscrambled by the book's own reader in a headless Chromium."""
    from playwright.sync_api import Error, sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            page = browser.new_page(user_agent=BROWSER)
            page.add_init_script(CATCH_LIST)
            page.goto(book_link(book), wait_until="domcontentloaded", timeout=60_000)
            page.wait_for_function(LIST_READY, timeout=60_000)
            return page.evaluate("Array.isArray(window.fliphtml5_pages) && window.fliphtml5_pages.length ? window.fliphtml5_pages : window.__dealDeskPages")
        except Error:
            raise FlipbookError("The book's reader didn't give its list of pages. Try again later.") from None
        finally:
            browser.close()


# --- The pictures and the PDF ----------------------------------------------------------------------------------------

def as_jpeg(data: bytes) -> tuple[bytes, int, int]:
    """A page picture as a colour JPEG (kept as it is if it already is one), with its width and height."""
    from PIL import Image, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(data)) as img:
            size = img.size
            if img.format == "JPEG" and img.mode == "RGB":
                return data, *size
            if img.mode in ("RGBA", "LA", "P"):
                img = img.convert("RGBA")
                white = Image.new("RGB", size, "white")
                white.paste(img, mask=img.getchannel("A"))
                img = white
            out = io.BytesIO()
            img.convert("RGB").save(out, "JPEG", quality=88)
            return out.getvalue(), *size
    except (UnidentifiedImageError, OSError):
        raise FlipbookError("A page didn't come back as a picture.") from None


def fetch_page(http: httpx.Client, book: str, path: str, number: int) -> tuple[bytes, int, int]:
    for url in page_urls(book, path):
        for attempt in range(3):
            try:
                response = http.get(url, headers={"Referer": book_link(book)})
            except httpx.HTTPError:
                time.sleep(2 * attempt + 1)
                continue
            if response.status_code == 200 and response.content:
                try:
                    return as_jpeg(response.content)
                except FlipbookError:
                    break
            if response.status_code < 500:
                break  # not at this address: try the next one
            time.sleep(2 * attempt + 1)
    raise FlipbookError(f"Page {number}'s picture wouldn't download. Try again later.")


def pdf_from_jpegs(pages: list[tuple[bytes, int, int]], width: float) -> bytes:
    """One PDF page per JPEG, each as wide as the book's pages and as tall as its picture's shape needs."""
    # Objects: 1 the catalog, 2 the page tree, then three for each page: its picture, its drawing and the page.
    kids = b" ".join(b"%d 0 R" % (5 + 3 * i) for i in range(len(pages)))
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [%s] /Count %d >>" % (kids, len(pages))]
    for i, (data, w, h) in enumerate(pages):
        height = width * h / w
        drawing = b"q %.2f 0 0 %.2f 0 0 cm /Im0 Do Q" % (width, height)
        objects += [
            b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 "
            b"/Filter /DCTDecode /Length %d >>\nstream\n%s\nendstream" % (w, h, len(data), data),
            b"<< /Length %d >>\nstream\n%s\nendstream" % (len(drawing), drawing),
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2f %.2f] /Resources << /XObject << /Im0 %d 0 R >> >> /Contents %d 0 R >>"
            % (width, height, 3 + 3 * i, 4 + 3 * i),
        ]
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    starts = []
    for number, body in enumerate(objects, 1):
        starts.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    table = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % at for at in starts)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, table)
    return bytes(out)


def upload(http: httpx.Client, address: str, pdf: bytes) -> str:
    """Send the PDF to the upload the website started in the business's Drive folder. Returns the file's ID."""
    try:
        response = http.put(address, content=pdf, headers={"Content-Type": "application/pdf"}, timeout=300, follow_redirects=False)
    except httpx.HTTPError:
        raise FlipbookError("Google Drive didn't answer while the PDF was being sent. Try again.") from None
    if response.status_code in (200, 201):
        return str(response.json().get("id", ""))
    if response.status_code in (404, 410):
        raise FlipbookError("Google's upload address for it expired (they last a week). Try again.")
    raise FlipbookError(f"Google Drive didn't take the PDF (HTTP {response.status_code}). Try again.")


def make_pdf(book: str, http: httpx.Client, reader) -> tuple[bytes, int]:
    """The whole book as one PDF, and how many pages it has."""
    if not BOOK.match(book or ""):
        raise FlipbookError("That isn't a link to a FlipHTML5 book.")
    try:
        response = http.get(f"{SITE}/{book}/javascript/config.js", headers={"Referer": book_link(book)})
    except httpx.HTTPError:
        raise FlipbookError("FlipHTML5 didn't answer. Try again later.") from None
    if response.status_code in (403, 404, 410):
        raise FlipbookError("FlipHTML5 says that book doesn't exist any more, or isn't public.")
    if response.status_code != 200:
        raise FlipbookError(f"FlipHTML5 didn't answer (HTTP {response.status_code}). Try again later.")
    config = read_config(response.text)
    if not config:
        raise FlipbookError("The book's details couldn't be read.")
    entries = config.get("fliphtml5_pages")
    paths = page_paths(entries) or page_paths(reader(book))
    if not paths:
        raise FlipbookError("The book has no pages to save.")
    try:
        width = float((config.get("meta") or {}).get("pageWidth") or PAGE_WIDTH)
    except (TypeError, ValueError):
        width = PAGE_WIDTH
    width = width if 100 <= width <= 5000 else PAGE_WIDTH
    with ThreadPoolExecutor(WORKERS) as pool:
        pages = list(pool.map(lambda numbered: fetch_page(http, book, numbered[1], numbered[0] + 1), enumerate(paths)))
    return pdf_from_jpegs(pages, width), len(pages)


# --- The queue -------------------------------------------------------------------------------------------------------

def run(db, http: httpx.Client | None = None, reader=read_in_browser, now: datetime | None = None) -> int:
    """Make the PDFs waiting in the flipbooks table. Returns how many were saved to Drive."""
    now = now or datetime.now(timezone.utc)
    for stuck in db.rows("flipbooks", status="eq.working", started_at=f"lt.{(now - STUCK).isoformat()}"):
        db.change("flipbooks", stuck["id"], status="failed", problem="The bot stopped part way. Try again.", finished_at=_now())
    jobs = db.rows("flipbooks", status="eq.queued", order="asked_at.asc", limit=str(AT_ONCE))
    if not jobs:
        return 0
    client = http or httpx.Client(timeout=60, follow_redirects=True, headers={"User-Agent": BROWSER})
    made = 0
    try:
        for job in jobs:
            db.change("flipbooks", job["id"], status="working", started_at=_now())
            try:
                pdf, pages = make_pdf(job.get("book", ""), client, reader)
                if not job.get("upload_url"):
                    raise FlipbookError("There was no Drive upload waiting for it. Try again.")
                file_id = upload(client, job["upload_url"], pdf)
            except FlipbookError as e:
                db.change("flipbooks", job["id"], status="failed", problem=str(e), finished_at=_now())
                log.warning("Flipbook %s didn't work.", job["id"])
                continue
            except Exception as e:  # noqa: BLE001 - recorded on the job, so one bad book doesn't stop the rest
                db.change("flipbooks", job["id"], status="failed", finished_at=_now(),
                          problem=f"Something went wrong making the PDF ({type(e).__name__}). Try again.")
                log.warning("Flipbook %s failed: %s", job["id"], type(e).__name__)
                continue
            db.change("flipbooks", job["id"], status="done", pages_saved=pages, drive_file_id=file_id, upload_url=None, finished_at=_now())
            db.add("activity", {"business_id": job["business_id"], "who": "Bot",
                                "text": f"Saved {job['file_name']} in the Drive folder ({pages} pages)"})
            # The document reader reads the new PDF on its next run (every 30 minutes), then the analyst reviews it.
            db.save("read_requests", {"business_id": job["business_id"], "requested_by": "Agent", "requested_at": _now()}, "business_id")
            log.info("Flipbook %s: %d pages saved to Drive.", job["id"], pages)
            made += 1
    finally:
        if http is None:
            client.close()
    return made


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()
