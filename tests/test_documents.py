"""The document reader, with a fake Drive folder and a fake Gemini: no network."""
import io
from datetime import datetime, timezone

from openpyxl import Workbook

from bizbot import documents
from bizbot.budget import BudgetBlocked
from test_replies import FakeDb, matches

NOW = datetime(2026, 12, 11, 2, 0, tzinfo=timezone.utc)


class Desk(FakeDb):
    def __init__(self):
        super().__init__()
        self.tables.update({"read_requests": [], "read_failures": [], "evaluations": [], "worksheets": [], "name_suggestions": [], "businesses": [
            {"id": "bsale:1", "name": "Pilates studio | Applecross", "suburb": "Applecross", "price_text": "$350,000"}]})

    def rows(self, table, **filters):
        tests = {k: v for k, v in filters.items() if k not in ("select", "order", "limit")}
        return [r for r in self.tables[table] if all(r.get(k) is None if v == "is.null" else matches(r.get(k), v) for k, v in tests.items())]

    def remove(self, table, **filters):
        self.tables[table] = [r for r in self.tables[table] if not all(matches(r.get(k), v) for k, v in filters.items())]


def spreadsheet() -> bytes:
    book = Workbook()
    book.active.append(["Year", "Sales", "Net profit"])
    book.active.append(["FY2025", 452000, 151000])
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


class Drive:
    def __init__(self, files):
        self.listing = files
        self.downloads = []

    def files(self, folder_id):
        return self.listing

    def download(self, f):
        self.downloads.append(f["name"])
        return {"P&L FY25.xlsx": spreadsheet()}.get(f["name"], b"%PDF-1.4 not really")

    def export(self, f, mime):
        return "Lease: 5 years from 2024, 2 options."


FOLDER = [
    {"id": "f1", "name": "Information Memorandum.pdf", "mimeType": "application/pdf", "modifiedTime": "2026-12-10T01:00:00Z"},
    {"id": "f2", "name": "P&L FY25.xlsx", "mimeType": documents.XLSX, "modifiedTime": "2026-12-10T01:00:00Z"},
    {"id": "f3", "name": "Signed NDA.pdf", "mimeType": "application/pdf", "modifiedTime": "2026-12-09T01:00:00Z"},
    {"id": "f4", "name": "Communication", "mimeType": documents.GOOGLE_DOC, "modifiedTime": "2026-12-10T01:00:00Z"},
    {"id": "f5", "name": "Lease summary", "mimeType": documents.GOOGLE_DOC, "modifiedTime": "2026-12-10T01:00:00Z"},
    {"id": "f6", "name": "Old.pptx", "mimeType": "application/vnd.ms-powerpoint", "modifiedTime": "2026-12-10T01:00:00Z"},
    {"id": "f7", "name": "Outlook-Follow us .png", "mimeType": "image/png", "size": "9000", "modifiedTime": "2026-12-10T01:00:00Z"},
    {"id": "f8", "name": "Scan of P&L.jpg", "mimeType": "image/jpeg", "size": "900000", "modifiedTime": "2026-12-10T01:00:00Z"},
    {"id": "f9", "name": "photo.jpg", "mimeType": "image/jpeg", "size": "20000", "modifiedTime": "2026-12-10T01:00:00Z"},
]


def answer(**over):
    return {
        "business_documents": True, "verdict": "Worth a closer look", "headline": "A Pilates studio — steady members.",
        "asking_price": "$350,000 (IM.pdf p2)", "years": [{"year": "FY2025", "turnover": "$452,000", "profit": "$151,000"}],
        "adjusted_profit": "Not shown", "price_to_profit": "2.3x", "lease": "5 years", "staff": "4", "owner_involvement": "Part time",
        "strengths": ["Members"], "risks": ["Lease"], "missing": ["Tax returns"], "questions": ["Why sell?"],
        "facts": {"real_name": {"value": "Core Pilates Applecross", "source": "IM.pdf p1"},
                  "annual_turnover": {"value": "$452,000", "source": "P&L FY25.xlsx"},
                  "annual_profit": {"value": 151000, "source": "P&L FY25.xlsx"},
                  "product": {"value": "Reformer Pilates classes", "source": "IM.pdf p3"},
                  "location": {"value": "Applecross", "source": "IM.pdf p1"},
                  "industry": {"value": "Fitness (IM.pdf p2)", "source": "IM.pdf p2"},
                  "asking_price": {"value": "around 350k", "source": "IM.pdf p2"}}, **over}


def fake_gemini(result=None):
    def ask(db, helper, model, prompt, **kw):
        ask.calls.append({"helper": helper, "prompt": prompt, **kw})
        return result or answer()

    ask.calls = []
    return ask


def desk(stage="Documents in", **tracking):
    db = Desk()
    db.tables["tracking"].append({"business_id": "bsale:1", "stage": stage, "drive_folder_id": "folder", "archived_at": None,
                                  "display_name": None, "location": None, "product": "Pilates", "turnover": None, "profit": None,
                                  "asking_price": None, **tracking})
    return db


def test_reads_the_business_documents_but_not_the_nda_or_the_desk_s_own_doc():
    db, drive, ask = desk(), Drive(FOLDER), fake_gemini()
    assert documents.run(db, drive, ask, NOW) == 1
    call = ask.calls[0]
    assert [mime for mime, _ in call["files"]] == ["application/pdf", "image/jpeg"]  # the IM, then the scanned P&L
    assert "Outlook" not in call["prompt"] and "photo.jpg" not in call["prompt"]
    assert "Sales,Net profit" in call["prompt"] and "Lease: 5 years" in call["prompt"]
    assert "Signed NDA" not in call["prompt"] and "Communication" not in call["prompt"]
    assert "Signed NDA.pdf" not in drive.downloads
    summary = db.tables["evaluations"][0]["summary"]
    assert any("Old.pptx" in m for m in summary["missing"])
    assert "—" not in summary["headline"]


def test_fills_only_blank_fields_and_keeps_where_each_came_from():
    db = desk()
    db.tables["worksheets"].append({"business_id": "bsale:1", "kind": "review", "data": {"product": "Tom's own words"}})
    documents.run(db, Drive(FOLDER), fake_gemini(), NOW)
    t = db.tables["tracking"][0]
    assert t["turnover"] == 452000 and t["profit"] == 151000 and t["location"] == "Applecross"
    assert t["product"] == "Pilates"  # Tom's value stays
    assert t["asking_price"] is None  # "around 350k" isn't a plain figure
    review = db.tables["worksheets"][0]["data"]
    assert review["product"] == "Tom's own words"
    assert review["business"] == "Core Pilates Applecross (IM.pdf p1)"
    assert review["industry"] == "Fitness (IM.pdf p2)"  # the source isn't written twice
    assert review["monthly_turnover"] == "37667"
    filled = db.tables["evaluations"][0]["filled"]
    assert filled["overview.turnover"]["source"] == "P&L FY25.xlsx"
    # The documents name the business: the deal takes that name at once, and the folder is queued to be renamed.
    assert t["display_name"] == "Core Pilates Applecross" and db.tables["name_suggestions"][0]["status"] == "accepted"
    assert db.tables["settings"][0]["value"] == '["bsale:1"]'


def test_toms_own_name_for_the_deal_is_kept():
    db = desk(display_name="Core Pilates")
    documents.run(db, Drive(FOLDER), fake_gemini(), NOW)
    assert db.tables["tracking"][0]["display_name"] == "Core Pilates" and not db.tables["name_suggestions"]


def test_the_same_files_are_never_paid_for_twice():
    db, ask = desk(), fake_gemini()
    documents.run(db, Drive(FOLDER), ask, NOW)
    assert documents.run(db, Drive(FOLDER), ask, NOW) == 0
    changed = [dict(f, modifiedTime="2026-12-12T00:00:00Z") if f["id"] == "f2" else f for f in FOLDER]
    assert documents.run(db, Drive(changed), ask, NOW) == 1
    assert len([c for c in ask.calls if c["helper"] == "Document reader"]) == 2


def test_early_deals_wait_for_the_button_and_then_move_on():
    db, ask = desk(stage="Approached"), fake_gemini()
    assert documents.run(db, Drive(FOLDER), ask, NOW) == 0
    db.tables["read_requests"].append({"business_id": "bsale:1", "requested_by": "Tom"})
    db.tables["enquiries"].append({"id": 7, "business_id": "bsale:1", "status": "Documents in"})
    assert documents.run(db, Drive(FOLDER), ask, NOW) == 1
    assert db.tables["tracking"][0]["stage"] == "Documents in"
    assert db.tables["enquiries"][0]["status"] == "Evaluated"
    assert db.tables["read_requests"] == []
    # The analyst turns the reading into Tom's one decision: meet the owner, ask for more, or pass.
    task = db.tables["actions"][0]
    assert task["title"].startswith("Do you want to meet the owner") and task["payload"]["kind"] == "decide"
    assert [c["helper"] for c in ask.calls] == ["Document reader", "Deal analyst"]


def test_an_nda_alone_doesn_t_move_the_deal():
    db = desk(stage="Approached")
    db.tables["read_requests"].append({"business_id": "bsale:1", "requested_by": "Tom"})
    documents.run(db, Drive(FOLDER), fake_gemini(answer(business_documents=False)), NOW)
    assert db.tables["tracking"][0]["stage"] == "Approached"


def test_a_button_press_on_a_deal_with_no_folder_says_why():
    db = desk(drive_folder_id=None)
    db.tables["read_requests"].append({"business_id": "bsale:1", "requested_by": "Tom"})
    assert documents.run(db, Drive(FOLDER), fake_gemini(), NOW) == 0
    assert "no Drive folder" in db.tables["activity"][-1]["text"]
    assert db.tables["read_requests"] == []


def test_the_budget_stops_the_run_and_keeps_the_request():
    db = desk()

    def blocked(*a, **kw):
        raise BudgetBlocked("cap")

    assert documents.run(db, Drive(FOLDER), blocked, NOW) == 0
    assert db.tables["evaluations"] == []


def test_under_management_takes_the_overview_s_choice():
    assert documents.choice("Yes, run by the manager") == "Yes" and documents.choice("Partially: owner does sales") == "Partly"
    assert documents.choice("The owner works 3 days") is None


def test_the_history_names_what_was_filled_in_words():
    db = desk()
    documents.run(db, Drive(FOLDER), fake_gemini(), NOW)
    line = next(a["text"] for a in db.tables["activity"] if a["text"].startswith("Read "))
    assert "Filled in location, profit, turnover, 4 Deal Review fields." in line, line


def test_a_failed_read_is_not_paid_for_again_until_someone_asks():
    from bizbot.gemini import GeminiError

    db = desk()
    calls = []

    def broken(*a, **kw):
        calls.append(1)
        raise GeminiError("stopped with MAX_TOKENS")

    assert documents.run(db, Drive(FOLDER), broken, NOW) == 0
    assert documents.run(db, Drive(FOLDER), broken, NOW) == 0
    assert len(calls) == 1 and "MAX_TOKENS" in db.tables["activity"][-1]["text"]
    db.tables["read_requests"].append({"business_id": "bsale:1", "requested_by": "Tom"})
    assert documents.run(db, Drive(FOLDER), fake_gemini(), NOW) == 1
    assert db.tables["read_failures"] == []


def test_money_reads_plain_amounts_only():
    assert documents.money("$452,000") == 452000 and documents.money(151000) == 151000
    assert documents.money("around 350k") is None and documents.money("0") is None and documents.money("") is None


def test_only_the_newest_version_of_a_document_is_read():
    # Tom's note: "V3 ... Business Profile.pdf" and "V4 ..." were both "too much to read in one go".
    files = [{"name": "V3 Core Focus Pilates Business Profile.pdf", "mimeType": "application/pdf", "modifiedTime": "2026-12-01"},
             {"name": "V4 Core Focus Pilates Business Profile.pdf", "mimeType": "application/pdf", "modifiedTime": "2026-11-30"},
             {"name": "P&L FY24.pdf", "mimeType": "application/pdf"}, {"name": "P&L FY25.pdf", "mimeType": "application/pdf"}]
    chosen, skipped = documents.pick(files)
    assert [f["name"] for f in chosen] == ["V4 Core Focus Pilates Business Profile.pdf", "P&L FY24.pdf", "P&L FY25.pdf"]
    assert skipped == ["V3 Core Focus Pilates Business Profile.pdf (an older version)"]


def test_a_pdf_too_big_to_send_is_read_as_words():
    from pypdf import PdfWriter
    import io

    out = io.BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.write(out)
    assert documents.pdf_words(out.getvalue()) == ""  # pictures only (here: nothing): no words to read


def test_a_server_hiccup_keeps_the_request_and_makes_no_task(monkeypatch):
    from bizbot.broker import AgentError
    db = desk()
    db.tables["read_requests"].append({"business_id": "bsale:1", "requested_by": "Margaret", "story": "mail:m1"})

    def blip(*a, **k):
        raise AgentError("The database refused that (HTTP 522): <!DOCTYPE html><html><body>Connection timed out</body></html>")
    monkeypatch.setattr(documents, "read_deal", blip)
    for _ in range(3):
        documents.run(db, Drive(FOLDER), fake_gemini(), NOW)
        assert db.tables["read_requests"] and not db.tables["actions"]
    # The fourth time it isn't passing: Tom hears, in plain words, with no web page in the title.
    documents.run(db, Drive(FOLDER), fake_gemini(), NOW)
    task = db.tables["actions"][0]
    assert not db.tables["read_requests"] and "<" not in task["title"] and "HTTP 522" in task["title"]


def test_documents_an_email_promised_are_waited_for_then_read_then_the_stage_moves():
    db, ask = desk(stage="NDA signed"), fake_gemini()
    db.tables["read_requests"].append({"business_id": "bsale:1", "requested_by": "Reply reader", "requested_at": "2026-12-10T20:00:00Z"})
    assert documents.run(db, Drive([]), ask, NOW) == 0  # nothing in the folder yet: no stage move, no "couldn't read" task
    assert db.tables["tracking"][0]["stage"] == "NDA signed" and db.tables["actions"] == [] and db.tables["read_requests"]
    assert documents.run(db, Drive(FOLDER), ask, NOW) == 1  # the files landed
    assert db.tables["tracking"][0]["stage"] == "Documents in" and db.tables["read_requests"] == []


def test_promised_documents_that_never_land_become_one_task_after_two_days():
    db = desk(stage="NDA signed")
    db.tables["read_requests"].append({"business_id": "bsale:1", "requested_by": "Reply reader", "requested_at": "2026-12-08T20:00:00Z"})
    documents.run(db, Drive([]), fake_gemini(), NOW)
    assert db.tables["actions"][0]["key"] == "docs_missing" and db.tables["read_requests"] == []
    assert db.tables["tracking"][0]["stage"] == "NDA signed"


def test_the_brokers_write_up_is_read_before_the_raw_records():
    # Indi Kids, 17 Dec: the Confidential Summary Booklet was left out while BAS forms were read.
    from bizbot import documents
    names = ["APR 26 PAYG.pdf", "FY26 Q4 BAS - Apr-Jun 2026.pdf", "Payroll Summary 2025.pdf", "Lease.pdf", "P&L FY25.pdf",
             "INDI KIDS PHOTOGRAPHY - Confidential Summary Booklet.pdf", "Common Buyer Q&As - INDI KIDS PHOTOGRAPHY.pdf"]
    chosen, _ = documents.pick([{"id": n, "name": n, "mimeType": "application/pdf"} for n in names])
    order = [f["name"] for f in chosen]
    assert order[:2] == ["Common Buyer Q&As - INDI KIDS PHOTOGRAPHY.pdf", "INDI KIDS PHOTOGRAPHY - Confidential Summary Booklet.pdf"]
    assert order[2:4] == ["P&L FY25.pdf", "Lease.pdf"]
    assert set(order[4:]) == {"APR 26 PAYG.pdf", "FY26 Q4 BAS - Apr-Jun 2026.pdf", "Payroll Summary 2025.pdf"}
