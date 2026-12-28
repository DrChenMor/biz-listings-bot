import shutil
from dataclasses import replace
from email.message import EmailMessage
from io import BytesIO
from types import SimpleNamespace

import pytest
from PIL import Image
from pypdf import PdfReader
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from bizbot.broker import AgentError, agent, forms, is_live, mailbox, reader, signing
from bizbot.broker.buyer import TEST_BUYER, load
from bizbot.broker.database import Database

BUSINESS = {"id": "bsale:1", "name": "Dog Grooming", "status": "Available", "on_sheet": True, "kind": "sale", "site": "bsale", "url": "https://bsale.example/1"}
FIELDS = [
    {"field": "signature", "page": 1, "label": "Signature:", "occurrence": 1, "place": "right"},
    {"field": "name", "page": 1, "label": "Name:", "occurrence": 1, "place": "right"},
    {"field": "date", "page": 1, "label": "Date:", "occurrence": 1, "place": "right"},
]


def nda_pdf() -> bytes:
    sheet = BytesIO()
    drawing = canvas.Canvas(sheet, pagesize=A4)
    drawing.drawString(72, 760, "Confidentiality Agreement")
    for y, label in ((170, "Signature:"), (150, "Name:"), (130, "Date:")):
        drawing.drawString(72, y, label)
    drawing.save()
    return sheet.getvalue()


def page_text(pdf: bytes) -> str:
    return PdfReader(BytesIO(pdf)).pages[0].extract_text()


class MemoryDatabase(Database):
    def __init__(self):
        self.tables = {"businesses": [dict(BUSINESS)], "enquiries": [], "agent_emails": [], "agent_documents": [], "activity": [], "tracking": [], "mail": []}
        self.saved, self.files = {}, {}

    def rows(self, table, **filters):
        wanted = {k: v[3:] for k, v in filters.items() if str(v).startswith("eq.")}
        return [r for r in self.tables[table] if all(str(r.get(k)).lower() == v.lower() for k, v in wanted.items())]

    def add(self, table, row):
        self.tables[table].append({"id": len(self.tables[table]) + 1, **row})
        return self.tables[table][-1]

    def change(self, table, row_id, **fields):
        next(r for r in self.tables[table] if r["id"] == row_id).update(fields)

    def claim(self, table, row_id, was, **fields):
        row = next(r for r in self.tables[table] if r["id"] == row_id)
        if row.get("status") != was:
            return False
        row.update(fields)
        return True

    def save(self, table, row, key):
        self.saved[table] = row

    def upload(self, path, data, content_type):
        self.files[path] = data

    def download(self, path):
        return self.files[path]


class SendingMailbox:
    def __init__(self):
        self.sent = []

    def reply(self, mail, reply_address, body, attachment):
        self.sent.append((mail.sender, reply_address, attachment))
        return "<out@agent>"


def setup_enquiry(status="Sent"):
    db = MemoryDatabase()
    return db, db.add("enquiries", {"business_id": "bsale:1", "status": status})


def reply_with(name="nda.pdf", data=None) -> mailbox.Mail:
    attachment = mailbox.Attachment(name, data or nda_pdf(), "application/pdf")
    return mailbox.Mail("<1@broker>", 1, "broker@agency.example", "Your enquiry", "Please sign the attached.", attachments=[attachment])


def reading(kind, nda=(), documents=(), link_only=False):
    return {"kind": kind, "summary": f"A {kind} reply", "nda_files": list(nda), "document_files": list(documents), "link_only": link_only}


def test_the_agent_stays_in_test_mode_unless_told_otherwise(monkeypatch):
    monkeypatch.delenv("AGENT_LIVE", raising=False)
    assert not is_live() and load(False) is TEST_BUYER
    monkeypatch.setenv("AGENT_LIVE", "yes")
    assert is_live()


def test_each_enquiry_gets_its_own_address():
    assert TEST_BUYER.address_for(12) == "test.buyer+e12@example.com"
    assert TEST_BUYER.form_fields(12)["email"] == "test.buyer+e12@example.com"


def test_going_live_needs_a_complete_buyer_profile(monkeypatch):
    monkeypatch.setenv("BUYER_PROFILE", '{"name": "Sam"}')
    with pytest.raises(AgentError, match="email, phone, postcode"):
        load(True)


def test_a_reply_is_matched_to_its_enquiry_and_keeps_only_document_files():
    message = EmailMessage()
    message["From"] = "Pat Broker <pat@agency.example>"
    message["To"] = "deals+e7@gmail.com"
    message["Subject"] = "Re: Dog Grooming"
    message["Message-ID"] = "<abc@agency.example>"
    message.set_content("Hello")
    message.add_attachment(b"%PDF", maintype="application", subtype="pdf", filename="../../N D A.pdf")
    message.add_attachment(b"MZ", maintype="application", subtype="octet-stream", filename="run-me.exe")
    mail = mailbox.parse_mail(message.as_bytes())
    assert (mail.enquiry_id, mail.sender, mail.message_id) == (7, "pat@agency.example", "<abc@agency.example>")
    assert [a.name for a in mail.attachments] == ["N_D_A.pdf"]


def test_mail_to_the_plain_address_belongs_to_no_enquiry():
    message = EmailMessage()
    message["To"] = "deals@gmail.com"
    message.set_content("Newsletter")
    assert mailbox.parse_mail(message.as_bytes()).enquiry_id is None


def test_signing_writes_beside_the_labels():
    signed = signing.sign(nda_pdf(), FIELDS, {"name": "Sam Lee", "date": "1 November 2026"}, None)
    text = page_text(signed)
    assert "TEST SIGNATURE" in text and "Sam Lee" in text and "1 November 2026" in text


def test_a_missing_label_stops_the_signing():
    with pytest.raises(AgentError, match="Couldn't find"):
        signing.sign(nda_pdf(), [{**FIELDS[0], "label": "Signed for the buyer"}], {}, None)


def test_a_field_the_profile_cant_answer_stops_the_signing():
    field = {"field": "abn", "page": 1, "label": "Name:", "occurrence": 1, "place": "right"}
    with pytest.raises(AgentError, match="abn"):
        signing.sign(nda_pdf(), [FIELDS[0], field], {"abn": ""}, None)


def test_an_nda_with_nowhere_to_sign_is_not_signed():
    with pytest.raises(AgentError, match="where the buyer signs"):
        signing.sign(nda_pdf(), FIELDS[1:], {"name": "Sam", "date": "today"}, None)


@pytest.mark.skipif(not shutil.which("soffice"), reason="needs LibreOffice")
def test_other_files_become_pdfs():
    assert signing.to_pdf("note.txt", b"Hello").startswith(b"%PDF")


def test_a_file_type_that_cant_be_read_is_reported():
    with pytest.raises(AgentError):
        signing.to_pdf("photo.png", b"x")


def test_a_plain_nda_is_signed_but_not_emailed_in_test_mode(monkeypatch):
    db, enquiry = setup_enquiry()
    box = SendingMailbox()
    monkeypatch.setattr(reader, "read_reply", lambda *a: reading("nda", nda=["nda.pdf"]))
    monkeypatch.setattr(reader, "read_nda", lambda *a: {"plain": True, "concerns": [], "fields": FIELDS})
    agent.handle_mail(db, reply_with(), enquiry, box, None, TEST_BUYER, live=False)
    assert enquiry["status"] == "NDA ready" and box.sent == []
    signed = next(data for path, data in db.files.items() if "signed" in path)
    assert "Test Buyer" in page_text(signed)
    assert {d["kind"] for d in db.tables["agent_documents"]} == {"nda", "signed nda"}


def test_a_plain_nda_goes_back_to_the_broker_when_live(monkeypatch):
    db, enquiry = setup_enquiry()
    box = SendingMailbox()
    buyer = replace(TEST_BUYER, name="Sam Lee", email="deals@gmail.com")
    monkeypatch.setattr(reader, "read_reply", lambda *a: reading("nda", nda=["nda.pdf"]))
    monkeypatch.setattr(reader, "read_nda", lambda *a: {"plain": True, "concerns": [], "fields": FIELDS})
    agent.handle_mail(db, reply_with(), enquiry, box, None, buyer, live=True)
    assert enquiry["status"] == "Needs you" and box.sent == []  # no signature set up

    db, enquiry = setup_enquiry()
    png = BytesIO()
    Image.new("RGBA", (40, 12), (0, 0, 0, 255)).save(png, "PNG")
    agent.handle_mail(db, reply_with(), enquiry, box, None, replace(buyer, signature=png.getvalue()), live=True)
    assert enquiry["status"] == "NDA signed"
    assert box.sent[0][:2] == ("broker@agency.example", "deals+e1@gmail.com")
    assert [e["direction"] for e in db.tables["agent_emails"]] == ["in", "out"]


def test_an_nda_that_isnt_plain_goes_to_a_person(monkeypatch):
    db, enquiry = setup_enquiry()
    box = SendingMailbox()
    monkeypatch.setattr(reader, "read_reply", lambda *a: reading("nda", nda=["nda.pdf"]))
    monkeypatch.setattr(reader, "read_nda", lambda *a: {"plain": False, "concerns": ["A $500 fee"], "fields": FIELDS})
    agent.handle_mail(db, reply_with(), enquiry, box, None, TEST_BUYER, live=True)
    assert enquiry["status"] == "Needs you" and "A $500 fee" in enquiry["detail"] and box.sent == []


def test_a_second_nda_goes_to_a_person(monkeypatch):
    db, enquiry = setup_enquiry("NDA signed")
    monkeypatch.setattr(reader, "read_reply", lambda *a: reading("nda", nda=["nda.pdf"]))
    agent.handle_mail(db, reply_with(), enquiry, SendingMailbox(), None, TEST_BUYER, live=True)
    assert enquiry["status"] == "Needs you"


def test_documents_are_filed_and_evaluated(monkeypatch):
    db, enquiry = setup_enquiry("NDA signed")
    verdict = {"verdict": "Worth a closer look", "headline": "Steady profit"}
    seen = {}
    monkeypatch.setattr(reader, "read_reply", lambda *a: reading("documents", documents=["im.pdf"]))
    monkeypatch.setattr(reader, "evaluate", lambda client, business, files, budget: seen.update(files=[n for n, _ in files]) or verdict)
    agent.handle_mail(db, reply_with("im.pdf"), enquiry, SendingMailbox(), None, TEST_BUYER, live=False)
    assert enquiry["status"] == "Evaluated" and seen["files"] == ["im.pdf"]
    assert db.saved["evaluations"]["summary"] == verdict and db.saved["tracking"]["stage"] == "Documents in"


@pytest.mark.parametrize("kind, link_only, status", [("declined", False, "Closed"), ("question", False, "Needs you"), ("nda", True, "Needs you"), ("auto_reply", False, "Sent")])
def test_other_replies_end_up_in_the_right_place(monkeypatch, kind, link_only, status):
    db, enquiry = setup_enquiry()
    monkeypatch.setattr(reader, "read_reply", lambda *a: reading(kind, link_only=link_only))
    agent.handle_mail(db, reply_with(), enquiry, SendingMailbox(), None, TEST_BUYER, live=False)
    assert enquiry["status"] == status


def test_a_failed_read_leaves_the_email_to_try_again(monkeypatch):
    db, enquiry = setup_enquiry()

    def fail(*args):
        raise AgentError("Claude stopped early")

    monkeypatch.setattr(reader, "read_reply", fail)
    with pytest.raises(AgentError):
        agent.handle_mail(db, reply_with(), enquiry, SendingMailbox(), None, TEST_BUYER, live=False)
    assert db.tables["agent_emails"] == []


def test_sold_or_unsupported_listings_are_not_approached():
    assert agent._cannot_approach({**BUSINESS, "status": "Sold"})
    assert agent._cannot_approach({**BUSINESS, "site": "healthdirect"})
    assert agent._cannot_approach(BUSINESS) == ""


def test_the_enquiry_states_only_the_buyers_details():
    message = agent.enquiry_message(BUSINESS, TEST_BUYER)
    assert "Dog Grooming" in message and TEST_BUYER.name in message and TEST_BUYER.phone in message


class FakeStream:
    def __init__(self, stop_reason):
        self.message = SimpleNamespace(stop_reason=stop_reason, content=[SimpleNamespace(type="text", text='{"kind": "nda"}')],
                                       usage={"input_tokens": 10, "output_tokens": 5})

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def get_final_message(self):
        return self.message


def fake_claude(stop_reason):
    return SimpleNamespace(messages=SimpleNamespace(stream=lambda **kwargs: FakeStream(stop_reason),
                                                    count_tokens=lambda **kwargs: SimpleNamespace(input_tokens=10)))


class OpenBudget:
    """A budget with room: the budget itself is tested in test_budget.py."""
    def __init__(self):
        self.recorded = []

    def check(self, *args):
        return {"model": "model", "provider": "anthropic"}

    def record(self, helper, price, usage, *args, **kwargs):
        self.recorded.append(helper)


def test_claudes_answer_is_read_only_when_it_finished():
    spend = OpenBudget()
    assert reader._ask(fake_claude("end_turn"), "model", "system", [], {}, 100, spend, "Reply reader", None) == {"kind": "nda"}
    with pytest.raises(AgentError):
        reader._ask(fake_claude("refusal"), "model", "system", [], {}, 100, spend, "Reply reader", None)
    assert spend.recorded == ["Reply reader", "Reply reader"], "a refused answer was still paid for"


@pytest.fixture(scope="module")
def browser():
    playwright = pytest.importorskip("playwright.sync_api")
    with playwright.sync_playwright() as p:
        try:
            chromium = p.chromium.launch()
        except Exception:
            pytest.skip("Chromium isn't installed")
        yield chromium
        chromium.close()


FORM = """<form onsubmit="window.sent = true; document.body.innerHTML = '<p>Thank you for your enquiry</p>'; return false">
  <input name="nameHere" placeholder="Name"><input type="email" name="emailHere"><input type="number" name="phone">
  <input name="localityHere" placeholder="Postcode"><textarea name="message"></textarea>
  <input type="checkbox" name="similarBusiness">{extra}<button type="submit">Send</button></form>"""
ANSWERS = {**TEST_BUYER.form_fields(1), "phone": "0400 000 000", "message": "Hello"}


def open_page(browser, html):
    page = browser.new_page()
    page.set_content(html)
    return page


def value(page, name):
    return page.input_value(f"[name={name}]")


def test_test_mode_fills_a_plain_form_and_sends_nothing(browser):
    page = open_page(browser, FORM.format(extra=""))
    outcome = forms.complete(page, ANSWERS, live=False)
    assert outcome.status == "Test only" and not page.evaluate("window.sent")
    assert (value(page, "nameHere"), value(page, "localityHere"), value(page, "message")) == ("Test Buyer", "6000", "Hello")
    assert value(page, "phone") == "0400000000" and value(page, "emailHere") == "test.buyer+e1@example.com"
    assert not page.is_checked("[name=similarBusiness]")


def test_a_plain_form_is_sent_when_live(browser):
    page = open_page(browser, FORM.format(extra=""))
    assert forms.complete(page, ANSWERS, live=True).status == "Sent" and page.evaluate("window.sent")


@pytest.mark.parametrize("extra", ['<div class="g-recaptcha" data-sitekey="x"></div>', '<input name="answer" placeholder="4 + 4 = ?">'])
def test_a_form_with_a_check_is_filled_and_left_for_a_person(browser, extra):
    page = open_page(browser, FORM.format(extra=extra))
    outcome = forms.complete(page, ANSWERS, live=True, person_wait=1)
    assert outcome.status == "Needs you" and not page.evaluate("window.sent")
    assert value(page, "nameHere") == "Test Buyer"
    if "answer" in extra:
        assert value(page, "answer") == ""


PERSON_TICKS = """<div class="g-recaptcha" data-sitekey="x"></div><textarea name="g-recaptcha-response" style="display:none"></textarea>
  <script>setTimeout(() => document.querySelector('[name=g-recaptcha-response]').value = 'token', 1500)</script>"""
PERSON_ANSWERS = """<input name="answer" placeholder="4 + 4 = ?"><script>setTimeout(() => document.querySelector('[name=answer]').value = '8', 1500)</script>"""


@pytest.mark.parametrize("extra", [PERSON_TICKS, PERSON_ANSWERS])
def test_the_agent_presses_send_once_a_person_has_done_the_check(browser, extra):
    page = open_page(browser, FORM.format(extra=extra))
    outcome = forms.complete(page, ANSWERS, live=True, person_wait=15)
    assert outcome.status == "Sent" and "agent pressed send" in outcome.detail and page.evaluate("window.sent")


def test_test_mode_never_waits_for_the_check(browser):
    page = open_page(browser, FORM.format(extra=PERSON_TICKS))
    assert forms.complete(page, ANSWERS, live=False).status == "Test only"
    page.wait_for_timeout(2500)
    assert not page.evaluate("window.sent")


def test_a_security_check_stops_the_enquiry(browser):
    page = open_page(browser, "<p>Verify you are human</p>" + FORM.format(extra=""))
    assert forms.complete(page, ANSWERS, live=True).status == "Stopped"
    assert value(page, "nameHere") == "" and not page.evaluate("window.sent")


def test_a_page_with_no_form_goes_to_a_person(browser):
    assert forms.complete(open_page(browser, "<p>Nothing here</p>"), ANSWERS, live=True).status == "Needs you"


# commercialrealestate.com.au: no <form>, a text box for the email, a plain button, and an invisible reCAPTCHA.
CRE_FORM = """<div><h2>Enquire</h2><div id="box">
  <label for="n">Name*</label><input type="text" name="name" id="n"><label for="p">Phone*</label><input type="text" name="phone" id="p">
  <label for="e">Email*</label><input type="text" name="email" id="e">
  <label><input type="checkbox" name="fin"> Financials &amp; turnover</label><label><input type="checkbox" name="disc"> Arrange private discussion</label>
  <label><input type="checkbox" name="lease"> Lease &amp; premises details</label>
  <textarea name="message" placeholder="Hi, I would like to know more"></textarea>
  <label><input type="checkbox" name="consentCreateAccount"> I'd like to create an account</label>
  <label><input type="checkbox" name="sendSimilarListings" checked> Email me similar opportunities</label>
  <button type="button" onclick="window.sent = true; document.getElementById('box').innerHTML = '<p>Thanks! Your enquiry has been sent</p>'">Submit</button>
</div><div class="grecaptcha-badge" style="visibility:hidden"><iframe src="https://www.google.com/recaptcha/api2/anchor?k=x&amp;size=invisible" style="display:none"></iframe></div></div>"""


def test_a_form_without_a_form_tag_is_filled_and_its_useful_boxes_ticked(browser):
    page = open_page(browser, CRE_FORM)
    outcome = forms.complete(page, ANSWERS, live=False)
    assert outcome.status == "Test only" and not page.evaluate("window.sent")
    assert (value(page, "name"), value(page, "email"), value(page, "message")) == ("Test Buyer", "test.buyer+e1@example.com", "Hello")
    assert page.is_checked("[name=fin]") and page.is_checked("[name=disc]")
    assert not any(page.is_checked(f"[name={n}]") for n in ("lease", "consentCreateAccount", "sendSimilarListings"))


def test_an_invisible_recaptcha_doesnt_wait_for_a_person(browser):
    page = open_page(browser, CRE_FORM)
    assert forms.complete(page, ANSWERS, live=True, person_wait=1).status == "Sent" and page.evaluate("window.sent")


def test_the_enquiry_reads_like_the_buyer():
    business = {**BUSINESS, "name": "Long-Standing Business — Forward Work | $285K Profit | $713,400",
                "seller": "Cameron Seale / Seale & Associates", "description": "Ref: 848"}
    message = agent.enquiry_message(business, TEST_BUYER)
    assert message.startswith("Hi Cameron,") and "(Ref: 848)" in message and "$713,400" not in message
    assert "—" not in message and "–" not in message and "Cheers," in message
    assert agent.enquiry_message({**BUSINESS, "seller": "Bonza Broker"}, TEST_BUYER).startswith("Hi there,")


def test_replies_go_to_the_buyers_own_address_unless_tagging_is_asked_for(monkeypatch):
    monkeypatch.setenv("BUYER_PROFILE", '{"name": "A B", "email": "a@b.co", "phone": "0400000000", "postcode": "6000"}')
    assert load(True).form_fields(5)["email"] == "a@b.co"
    monkeypatch.setenv("BUYER_PROFILE", '{"name": "A B", "email": "a@b.co", "phone": "0400000000", "postcode": "6000", "tag_replies": true}')
    assert load(True).form_fields(5)["email"] == "a+e5@b.co"


@pytest.mark.parametrize("tracking, mail, sent", [
    ({"stage": "Approached"}, [], True),
    ({"stage": "NDA signed"}, [], False),
    ({"stage": "Passed"}, [], False),
    ({"stage": "Approached", "archived_at": "2026-12-10"}, [], False),
    ({"stage": "Approached"}, [{"incoming": False}], False),
    ({"stage": "Approached"}, [{"incoming": True}], True),
])
def test_the_agent_stays_out_when_tom_is_already_in_touch(monkeypatch, tracking, mail, sent):
    db = MemoryDatabase()
    db.tables["tracking"].append({"business_id": BUSINESS["id"], **tracking})
    db.tables["mail"] += [{"business_id": BUSINESS["id"], **m} for m in mail]
    enquiry = db.add("enquiries", {"business_id": BUSINESS["id"], "status": "Queued"})
    monkeypatch.setattr(forms, "approach", lambda *a, **k: forms.Outcome("Sent", "Sent through the listing's form."))
    agent._send(db, None, enquiry, TEST_BUYER, live=True)
    assert (enquiry["status"] == "Sent") is sent


@pytest.mark.parametrize("outcome, note", [
    (forms.Outcome("Sent", "Sent through the listing's form."), "Follow-up 2 sent by the agent on the site"),
    (forms.Outcome("Needs you", "The site showed a security check."), "Follow-up 2 isn't sent yet: The site showed a security check."),
])
def test_a_follow_up_updates_the_deal_s_date_and_note(monkeypatch, outcome, note):
    # Tom's ask: when the agent follows up, the desk shows the date and a note saying it did.
    db = MemoryDatabase()
    db.tables["tracking"].append({"business_id": BUSINESS["id"], "stage": "Approached", "approached_on": "2026-11-17", "followed_up_on": "2026-12-11"})
    enquiry = db.add("enquiries", {"business_id": BUSINESS["id"], "status": "Queued", "follow_ups": 2})
    monkeypatch.setattr(forms, "approach", lambda *a, **k: outcome)
    agent._send(db, None, enquiry, TEST_BUYER, live=True)
    t = db.saved["tracking"]
    assert t["status_note"].startswith(note) and t["status_note_by"] == "Agent"
    assert ("followed_up_on" in t) is (outcome.status == "Sent")


def test_a_follow_up_that_waited_is_not_sent_once_the_broker_replied(monkeypatch):
    # Away (17 Dec): the Mac was off, the follow-up waited, the broker answered meanwhile. It must not go when the Mac is back.
    db = MemoryDatabase()
    db.tables["tracking"].append({"business_id": BUSINESS["id"], "stage": "Approached", "approached_on": "2026-11-17", "followed_up_on": "2026-12-01"})
    db.tables["mail"].append({"business_id": BUSINESS["id"], "incoming": True, "sent_at": "2026-12-12T02:00:00+00:00"})
    enquiry = db.add("enquiries", {"business_id": BUSINESS["id"], "status": "Queued", "follow_ups": 2, "sent_at": "2026-12-01T02:00:00+00:00"})
    monkeypatch.setattr(forms, "approach", lambda *a, **k: pytest.fail("a follow-up went to a broker who had replied"))
    agent._send(db, None, enquiry, TEST_BUYER, live=True)
    assert enquiry["status"] == "Replied" and "replied while this follow-up waited" in enquiry["detail"]


def test_a_follow_up_goes_when_the_deal_has_no_follow_up_date_yet():
    # 28 Dec: the missing date became the text "None", sorted after every real date, and the database refused the
    # question, so every pulse that day stopped on the first enquiry.
    db = MemoryDatabase()
    asked = []
    rows = db.rows
    db.rows = lambda table, **f: (asked.append(f.get("sent_at")) if table == "mail" else None) or rows(table, **f)
    db.tables["tracking"].append({"business_id": BUSINESS["id"], "stage": "Approached", "approached_on": "2026-12-15", "followed_up_on": None})
    enquiry = {"business_id": BUSINESS["id"], "status": "Queued", "follow_ups": 1, "sent_at": "2026-12-16T02:00:00+00:00"}
    assert agent._answered_since(db, enquiry) == ""
    assert asked == ["gte.2026-12-16"]


@pytest.mark.parametrize("name, description, ref", [
    ("Shop", "Ref: 848", "848"),
    ("Shop", "Reference No. 7.1 here", "7.1"),
    ("35513 Homestay Business", "Proven growth built on word-of-mouth referrals", "35513"),
    ("Homestay", "built on referrals and a reference from the council", ""),
])
def test_the_listing_reference_is_a_real_reference(name, description, ref):
    assert agent._listing_ref({"name": name, "description": description}) == ref


UNKNOWN_REPLY = """<form><input type="email" name="email"><textarea name="message"></textarea>
  <button type="button" onclick="window.presses = (window.presses || 0) + 1; document.querySelector('h1').textContent = 'All done, talk soon!'">Send</button>
</form><h1></h1>"""
LATE_CHECK = """<form><input type="email" name="email"><textarea name="message"></textarea>
  <button type="button" onclick="window.presses = (window.presses || 0) + 1;
    document.body.insertAdjacentHTML('beforeend', '<iframe src=&quot;https://www.google.com/recaptcha/api2/bframe?k=x&quot; style=&quot;width:300px;height:300px&quot;></iframe>')">Send</button>
</form>"""


def test_an_unknown_thank_you_is_read_by_the_judge(browser):
    page = open_page(browser, UNKNOWN_REPLY)
    seen = {}
    def judge(picture, words):
        seen.update(picture=picture, words=words)
        return "sent", "All done, talk soon!"
    outcome = forms.complete(page, ANSWERS, live=True, judge=judge)
    assert outcome.status == "Sent" and "All done, talk soon!" in outcome.detail
    assert seen["picture"].startswith(b"\x89PNG") and "All done" in seen["words"]


def test_without_a_judge_an_unknown_reply_stays_with_a_person(browser):
    page = open_page(browser, UNKNOWN_REPLY)
    assert forms.complete(page, ANSWERS, live=True).status == "Needs you" and page.evaluate("window.presses") == 1


def test_a_check_after_send_waits_for_a_person_and_never_presses_send_again(browser):
    page = open_page(browser, LATE_CHECK)
    outcome = forms.complete(page, ANSWERS, live=True, person_wait=2, judge=lambda p, w: ("not_sent", "Security check waiting"))
    assert outcome.status == "Needs you" and page.evaluate("window.presses") == 1


# Bsale put back an earlier listing's message after the agent typed: six enquiries went out about the wrong business.
_PUTS_BACK = """<script>
  let times = 0;
  document.addEventListener("input", (e) => {{
    if (e.target.tagName !== "TEXTAREA" || times >= {times}) return;
    times++;
    setTimeout(() => {{ e.target.value = 'I am interested in your listing "Baby Products"'; }}, 300);
  }});
</script>"""


def test_a_site_that_keeps_putting_back_an_old_message_is_never_sent(browser):
    page = open_page(browser, FORM.format(extra="") + _PUTS_BACK.format(times=99))
    outcome = forms.complete(page, ANSWERS, live=True, person_wait=1)
    assert outcome.status == "Needs you" and "message" in outcome.detail and not page.evaluate("window.sent")


def test_a_site_that_puts_back_an_old_message_once_is_filled_again_and_sent(browser):
    page = open_page(browser, FORM.format(extra="") + _PUTS_BACK.format(times=1))
    assert forms.complete(page, ANSWERS, live=True).status == "Sent" and page.evaluate("window.sent")


def test_an_enquiry_with_its_own_message_sends_those_words_even_when_already_in_touch(monkeypatch):
    db = MemoryDatabase()
    db.tables["tracking"].append({"business_id": BUSINESS["id"], "stage": "Approached"})
    db.tables["mail"].append({"business_id": BUSINESS["id"], "incoming": False})
    enquiry = db.add("enquiries", {"business_id": BUSINESS["id"], "status": "Queued", "follow_ups": 2,
                                   "detail": agent.OWN_MESSAGE, "message": "Hi Jo,\n\nSorry, wrong listing.\n\nCheers,"})
    typed = {}
    monkeypatch.setattr(forms, "approach", lambda page, url, fields, *a, **k: typed.update(fields) or forms.Outcome("Sent", "Sent."))
    agent._send(db, None, enquiry, TEST_BUYER, live=True)
    assert enquiry["status"] == "Sent" and typed["message"].startswith("Hi Jo,\n\nSorry, wrong listing.\n\nCheers,\n\n")
    assert db.saved["tracking"]["status_note"].startswith("Correction sent by the agent on the site")


def test_business2sell_messages_fit_its_500_characters_and_keep_the_ask_and_sign_off():
    long_title = "Managed Investment Exclusive Dealership arrangement supplying essential products/service into the essential Transport Industry."
    business = {"name": long_title, "seller": "", "site": "business2sell"}
    message = agent.enquiry_message(business, TEST_BUYER, follow_up=True)
    assert len(agent.fit_message(message, 500)) <= 500 and long_title in agent.fit_message(message, 500)  # the call line goes first
    huge = agent.enquiry_message({**business, "name": long_title * 3}, TEST_BUYER, follow_up=True)
    fitted = agent.fit_message(huge, 500)  # the title gets shortened too
    assert len(fitted) <= 500 and "…" in fitted
    assert "Information Memorandum" in fitted and fitted.endswith(huge.split("\n")[-1])
    assert "arrange a call" not in fitted
    assert agent.fit_message("short", 500) == "short" and agent.fit_message(message, None) == message
