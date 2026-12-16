"""The mail sorter checks each email is about the deal it was filed under, cheaply."""
from bizbot.broker import sorter
from test_replies import FakeDb


def desk():
    db = FakeDb()
    db.tables["tracking"] += [{"business_id": "cre:2021381453", "stage": "NDA signed", "display_name": None},
                              {"business_id": "bsale:847", "stage": "Approached", "display_name": "Binder Engineering"}]
    db.tables["businesses"] += [{"id": "cre:2021381453", "name": "Long-Standing Business, Forward Work Secured", "suburb": "South West WA"},
                                {"id": "bsale:847", "name": "Engineering business 847", "suburb": "Perth"}]
    return db


def mail(db, subject, body="", gid="m1", business="cre:2021381453"):
    db.tables["mail"].append({"gmail_id": gid, "business_id": business, "incoming": True, "sent_at": "2026-12-09T01:00:00Z",
                              "sender": "Cameron <c@cre.example>", "subject": subject, "body": body, "attachments": [], "checked": None})
    return db.tables["mail"][-1]


def no_ai(*a, **k):
    raise AssertionError("no AI needed")


def test_an_email_naming_the_deal_needs_no_ai():
    db = desk()
    m = mail(db, "Re: Long-Standing Business, Forward Work Secured", "Here's the IM.")
    assert sorter.run(db, no_ai) == 1 and m["checked"] == "this"


def test_welcome_emails_are_about_no_business():
    db = desk()
    m = mail(db, "Welcome to https://www.business2sell.com.au")
    sorter.run(db, no_ai)
    assert m["checked"] == "none"


def test_an_email_about_another_deal_on_the_desk_moves_there():
    db = desk()
    m = mail(db, "Updated IM - 847", "Please find the updated IM attached.")
    prompts = []

    def ask(db_, helper, model, prompt, **kw):
        prompts.append(prompt)
        return {"about": "deal 1", "name": "Binder Engineering", "why": "listing 847"}
    sorter.run(db, ask)
    assert m["business_id"] == "bsale:847" and m["checked"] == "moved" and "deal 1: Binder Engineering" in prompts[0]


def test_another_business_off_the_desk_makes_nothing_and_unsure_asks_tom():
    db = desk()
    a = mail(db, "Jacked Supplements: any questions?", gid="m1")
    b = mail(db, "Following up", gid="m2")
    sorter.run(db, lambda d, h, m, prompt, **k: {"about": "other", "name": "Jacked Supplements"} if "Jacked" in prompt.rsplit("The email, from", 1)[1] else {"about": "unsure"})
    assert b["checked"] == "unsure" and a["checked"] == "other" and a["about"] == "Jacked Supplements"
    task = db.tables["actions"][0]
    assert task["key"] == "which:m2" and task["payload"]["kind"] == "which_deal"


def test_a_price_is_not_a_listing_number_and_the_brokers_archived_deal_is_offered():
    db = desk()
    db.tables["businesses"][-2]["name"] = "Long-Standing Business | $285K profit | $713,400"
    db.tables["tracking"].append({"business_id": "cre:2021274559", "stage": "Documents in", "display_name": None, "archived_at": "2026-12-02"})
    db.tables["businesses"].append({"id": "cre:2021274559", "name": "Established Asset-Backed Business", "suburb": ""})
    mail(db, "Re: Confidentiality Agreement", "Once you have reviewed the IM for 847...", gid="old", business="cre:2021274559")["checked"] = "this"
    m = mail(db, "Updated IM - 847", "I've updated the IM for 847, and the price is $285K... wait no: 400 units.")
    prompts = []

    def ask(db_, helper, model, prompt, **kw):
        prompts.append(prompt)
        n = next(line.split(":")[0].split()[1] for line in prompt.splitlines() if "[archived]" in line)
        return {"about": f"deal {n}", "name": "Established Asset-Backed Business"}
    sorter.run(db, ask)
    assert prompts and "Re: Confidentiality Agreement" in prompts[0]
    assert m["business_id"] == "cre:2021274559" and m["checked"] == "moved"


def test_signature_links_are_not_opened():
    body = ("Here is the data room https://www.dropbox.com/s/abc/IM.pdf . Bonza https://www.bonza.com.au/ "
            "review https://g.co/kgs/x form https://7b.share-ap1.hsforms.com/2gk listing https://www.bonza.com.au/listing/847")
    assert sorter.links(body, "Bonza <info@bonza.com.au>") == ["https://www.dropbox.com/s/abc/IM.pdf", "https://www.bonza.com.au/listing/847"]


class FakeDrive:
    def __init__(self, files):
        self.saved = files

    def files(self, folder):
        return [{"id": n, "name": n, "mimeType": "application/pdf"} for n in self.saved]

    def download(self, f):
        return self.saved[f["name"]]


def test_the_binder_and_the_link_tell_the_sorter_which_business_and_a_later_look_closes_the_question(monkeypatch):
    import httpx
    db = desk()
    db.tables["tracking"][0]["drive_folder_id"] = "F1"
    m = mail(db, "Updated IM - 847", "The binder is attached. Documents: https://docs.example.com/room/9")
    m["attachments"] = ["Binder 847 V2.pdf", "image001.png"]
    monkeypatch.setattr(sorter, "pdf_start", lambda data, chars=700: "BINDER ENGINEERING PTY LTD Information Memorandum" if data == b"pdf" else "")
    http = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, html="<title>Data room: Binder Engineering</title>")))
    prompts = []

    def unsure(db_, helper, model, prompt, **kw):
        prompts.append(prompt)
        return {"about": "unsure"}
    sorter.run(db, unsure, drive=None, http=http)
    assert m["checked"] == "unsure" and "Data room: Binder Engineering" in prompts[0] and "first page" not in prompts[0]
    db.tables["actions"][0]["status"] = "open"  # the database's default
    # Twelve hours later the binder is in Drive: the sorter reads its cover, knows, and closes its question.
    from datetime import datetime, timedelta, timezone
    m["checked_at"] = "2026-12-09T02:00:00Z"
    later = datetime(2026, 12, 9, 15, 0, tzinfo=timezone.utc)

    def knows(db_, helper, model, prompt, **kw):
        prompts.append(prompt)
        return {"about": "deal 1", "name": "Binder Engineering"}
    sorter.run(db, knows, drive=FakeDrive({"Binder 847 V2.pdf": b"pdf"}), http=http, now=later)
    assert "first page: BINDER ENGINEERING" in prompts[1] and m["business_id"] == "bsale:847"
    assert db.tables["actions"][0]["status"] == "done"


def test_a_question_about_an_email_since_sorted_under_another_deal_is_closed():
    db = desk()
    mail(db, "Updated IM - 847", gid="m9", business="bsale:847")["checked"] = "moved"
    db.tables["actions"].append({"id": 66, "business_id": "cre:2021381453", "key": "which:m9", "status": "open", "title": 'Is "Updated IM - 847" about it?'})
    sorter.run(db, no_ai)
    assert db.tables["actions"][0]["status"] == "done"


def test_a_link_that_redirects_somewhere_broken_is_skipped():
    # Every cloud run crashed for a day on one broker's link: its redirect pointed at a bad address.
    import httpx

    class BadRedirects:
        def get(self, url, **kw):
            raise httpx.InvalidURL("For absolute URLs, path must be empty or begin with '/'")

        def close(self):
            pass
    db = desk()
    m = mail(db, "A business you might like", "Details here https://links.example.com/track/abc")
    assert sorter.run(db, lambda *a, **k: {"business": "this", "why": "it is"}, http=BadRedirects()) == 1 and m["checked"]


def test_files_from_a_broker_who_only_writes_about_this_deal_are_asked_about_not_dropped():
    # Tom's note, 16 Dec: the IM and Drive link came under the business's real name and were dropped as "another business".
    db = desk()
    mail(db, "Confidentiality Agreement", "Please sign.", gid="m1")["checked"] = "this"
    m = mail(db, "Thank you for signing the NDA", "Here is the folder: https://drive.google.com/drive/folders/abc", gid="m2")
    m["attachments"] = ["INDI KIDS - Summary Booklet.pdf"]
    sorter.run(db, lambda *a, **k: {"about": "other", "name": "Indi Kids Photography"})
    assert m["checked"] == "unsure" and db.tables["actions"][0]["payload"]["kind"] == "which_deal"
    assert "Indi Kids Photography" in db.tables["actions"][0]["detail"]
