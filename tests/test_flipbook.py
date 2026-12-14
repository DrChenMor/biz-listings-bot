import json
from datetime import datetime, timedelta, timezone
from io import BytesIO

import httpx
import pytest
from PIL import Image
from pypdf import PdfReader

from bizbot import flipbook
from bizbot.flipbook import FlipbookError, page_paths, page_urls, pdf_from_jpegs

NOW = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)
BOOK = "lxvrl/jtcz"


def picture(color, size=(60, 85), kind="WEBP", mode="RGB") -> bytes:
    out = BytesIO()
    Image.new(mode, size, color).save(out, kind)
    return out.getvalue()


class MemoryDatabase:
    """The flipbooks and activity tables, with the PostgREST filters the bot uses."""

    def __init__(self, *jobs):
        self.tables = {"flipbooks": [dict(j) for j in jobs], "activity": [], "read_requests": []}

    def rows(self, table, **filters):
        rows = self.tables[table]
        for key, value in filters.items():
            if key in ("order", "limit", "select"):
                continue
            op, _, wanted = str(value).partition(".")
            rows = [r for r in rows if (str(r.get(key)) == wanted if op == "eq" else str(r.get(key) or "") < wanted)]
        if "order" in filters:
            rows = sorted(rows, key=lambda r: r[filters["order"].split(".")[0]])
        return [dict(r) for r in rows[: int(filters.get("limit", len(rows)))]]

    def add(self, table, row):
        self.tables[table].append({"id": len(self.tables[table]) + 1, **row})
        return self.tables[table][-1]

    def change(self, table, row_id, **fields):
        next(r for r in self.tables[table] if r["id"] == row_id).update(fields)

    def save(self, table, row, key):
        self.tables[table] = [r for r in self.tables[table] if r.get(key) != row.get(key)] + [dict(row)]

    def job(self, row_id):
        return next(r for r in self.tables["flipbooks"] if r["id"] == row_id)


def job(row_id=1, **fields):
    return {"id": row_id, "business_id": "bsale:1", "book": BOOK, "file_name": "Keturah Day Spa Report.pdf", "status": "queued",
            "upload_url": f"https://upload.example/session/{row_id}", "asked_at": "2026-12-05T11:55:00+00:00", "started_at": None, **fields}


def config_js(pages, title="Keturah Day Spa Report", width=595.32) -> str:
    return "var htmlConfig = " + json.dumps({"meta": {"title": title, "pageCount": 3, "pageWidth": width}, "fliphtml5_pages": pages}) + ";"


class FakeSite:
    """FlipHTML5 and Google's upload address, answering from memory. Records what was asked for and what was sent."""

    def __init__(self, config, pictures, upload_status=200):
        self.config, self.pictures, self.upload_status = config, pictures, upload_status
        self.asked, self.sent = [], {}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        self.asked.append(url)
        if request.method == "PUT":
            self.sent[url] = request.content
            return httpx.Response(self.upload_status, json={"id": "drive-file-1"})
        if url.endswith("/javascript/config.js"):
            return httpx.Response(200, text=self.config) if self.config else httpx.Response(404)
        path = url.split(f"/{BOOK}/", 1)[-1]
        return httpx.Response(200, content=self.pictures[path]) if path in self.pictures else httpx.Response(404)

    def client(self):
        return httpx.Client(transport=httpx.MockTransport(self))


def no_browser(book):
    raise AssertionError("the browser isn't needed for a book whose page list is plain")


# --- The page list ---------------------------------------------------------------------------------------------------

def test_page_paths_from_the_shapes_flipbooks_use():
    entries = [
        {"n": ["./files/large/aaa.webp?1795678000"], "t": "./files/thumb/aaa.webp"},
        {"n": "files/large/bbb.jpg"},
        {"name": "ccc.webp"},
        "files/large/ddd.webp",
        {"n": ["https://online.fliphtml5.com/lxvrl/jtcz/files/large/eee.webp"]},
        {"n": ["./files/large/aaa.webp?1795678000"]},  # the same page twice is one page
        {"t": "files/thumb/only-a-thumbnail.webp"},  # no page picture: skipped
        {"n": []},
    ]
    assert page_paths(entries) == [
        "files/large/aaa.webp", "files/large/bbb.jpg", "files/large/ccc.webp", "files/large/ddd.webp",
        "https://online.fliphtml5.com/lxvrl/jtcz/files/large/eee.webp",
    ]


def test_page_paths_stay_on_fliphtml5():
    assert page_paths([{"n": ["https://evil.example/files/large/x.webp"]}, {"n": ["../../other/files/large/x.webp"]},
                       {"n": ["file:///etc/passwd"]}, {"n": ["//evil.example/x.webp"]}]) == []
    assert page_paths(None) == [] and page_paths("v010001scrambled") == []


def test_each_page_tries_its_own_picture_first_then_the_other_sizes():
    urls = page_urls(BOOK, "files/large/aaa.webp")
    assert urls[0] == "https://online.fliphtml5.com/lxvrl/jtcz/files/large/aaa.webp"
    assert "https://online.fliphtml5.com/lxvrl/jtcz/files/large/aaa.jpg" in urls
    assert urls[-1] == "https://online.fliphtml5.com/lxvrl/jtcz/files/thumb/aaa.png"
    assert len(urls) == len(set(urls)) == 6
    assert page_urls(BOOK, "https://static.fliphtml5.com/x/files/large/aaa.webp") == ["https://static.fliphtml5.com/x/files/large/aaa.webp"]


# --- The PDF ---------------------------------------------------------------------------------------------------------

def test_the_pdf_has_one_page_per_picture_at_the_books_page_size():
    pages = [flipbook.as_jpeg(picture("red", (100, 141))), flipbook.as_jpeg(picture("blue", (200, 100), "PNG", "RGBA"))]
    pdf = PdfReader(BytesIO(pdf_from_jpegs(pages, 595.32)))
    assert len(pdf.pages) == 2
    first, second = (p.mediabox for p in pdf.pages)
    assert round(float(first.width), 2) == 595.32 and round(float(first.height), 1) == round(595.32 * 141 / 100, 1)
    assert round(float(second.height), 2) == 297.66  # a wide page keeps its shape
    assert [len(p.images) for p in pdf.pages] == [1, 1]


def test_pictures_become_plain_jpegs_and_a_transparent_page_turns_white():
    data, width, height = flipbook.as_jpeg(picture((0, 0, 0, 0), (40, 30), "PNG", "RGBA"))
    with Image.open(BytesIO(data)) as img:
        assert (img.format, img.mode, img.size) == ("JPEG", "RGB", (40, 30)) and (width, height) == (40, 30)
        assert img.getpixel((5, 5))[0] > 240
    jpeg = picture("green", kind="JPEG")
    assert flipbook.as_jpeg(jpeg)[0] == jpeg  # already a colour JPEG: kept as it is
    with pytest.raises(FlipbookError):
        flipbook.as_jpeg(b"<html>Access denied</html>")


# --- A whole run -----------------------------------------------------------------------------------------------------

def plain_book():
    pages = [{"n": ["files/large/p1.webp"]}, {"n": ["files/large/p2.webp"]}, {"n": ["files/large/p3.webp"]}]
    return FakeSite(config_js(pages), {
        "files/large/p1.webp": picture("red"), "files/large/p2.webp": picture("green"), "files/large/p3.jpg": picture("blue", kind="JPEG"),
    })


def test_a_run_makes_the_pdf_sends_it_to_drive_and_says_so():
    site, db = plain_book(), MemoryDatabase(job())
    assert flipbook.run(db, site.client(), no_browser, now=NOW) == 1
    row = db.job(1)
    assert (row["status"], row["pages_saved"], row["drive_file_id"], row["upload_url"]) == ("done", 3, "drive-file-1", None)
    sent = site.sent["https://upload.example/session/1"]
    assert len(PdfReader(BytesIO(sent)).pages) == 3
    assert db.tables["activity"] == [{"id": 1, "business_id": "bsale:1", "who": "Bot",
                                      "text": "Saved Keturah Day Spa Report.pdf in the Drive folder (3 pages)"}]
    # Page 3 had no .webp, so its .jpg was used; the pages stay in the book's order.
    assert [Image.open(BytesIO(img.data)).getpixel((5, 5))[2] > 200 for img in PdfReader(BytesIO(sent)).pages[2].images] == [True]


def test_a_scrambled_page_list_is_read_through_the_books_own_reader():
    site = plain_book()
    site.config = config_js("v0100011046caKXrvERhuIYtzNbq6AWt3DTh4AZvwPcm8")
    asked = []

    def reader(book):
        asked.append(book)
        return [{"n": ["./files/large/p1.webp"]}, {"n": ["./files/large/p2.webp"]}]

    db = MemoryDatabase(job())
    assert flipbook.run(db, site.client(), reader, now=NOW) == 1
    assert asked == [BOOK] and db.job(1)["pages_saved"] == 2


def test_problems_are_written_on_the_job_in_words():
    gone = FakeSite("", {})
    db = MemoryDatabase(job())
    assert flipbook.run(db, gone.client(), no_browser, now=NOW) == 0
    assert db.job(1)["status"] == "failed" and "doesn't exist" in db.job(1)["problem"]

    missing = plain_book()
    del missing.pictures["files/large/p2.webp"]
    db = MemoryDatabase(job())
    flipbook.run(db, missing.client(), no_browser, now=NOW)
    assert db.job(1)["problem"] == "Page 2's picture wouldn't download. Try again later."
    assert not missing.sent  # nothing half made goes to Drive

    expired = plain_book()
    expired.upload_status = 404
    db = MemoryDatabase(job())
    flipbook.run(db, expired.client(), no_browser, now=NOW)
    assert "expired" in db.job(1)["problem"]


def test_a_bad_book_name_never_reaches_a_web_address():
    site, db = plain_book(), MemoryDatabase(job(book="lxvrl/../../evil"))
    flipbook.run(db, site.client(), no_browser, now=NOW)
    assert db.job(1)["status"] == "failed" and site.asked == []


def test_one_broken_book_doesnt_stop_the_next():
    site = plain_book()
    db = MemoryDatabase(job(1, upload_url=None), job(2, asked_at="2026-12-05T11:56:00+00:00"))
    assert flipbook.run(db, site.client(), no_browser, now=NOW) == 1
    assert [db.job(1)["status"], db.job(2)["status"]] == ["failed", "done"]


def test_a_job_a_crashed_run_left_half_done_is_marked_failed():
    long_ago = (NOW - timedelta(hours=2)).isoformat()
    db = MemoryDatabase(job(1, status="working", started_at=long_ago), job(2, status="working", started_at=NOW.isoformat()))
    flipbook.run(db, plain_book().client(), no_browser, now=NOW)
    assert db.job(1)["status"] == "failed" and "part way" in db.job(1)["problem"]
    assert db.job(2)["status"] == "working"  # another run may be making this one now


def test_nothing_waiting_does_nothing():
    site = plain_book()
    assert flipbook.run(MemoryDatabase(job(status="done")), site.client(), no_browser, now=NOW) == 0
    assert site.asked == []
