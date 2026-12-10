"""The agent signing a broker's online confidentiality form, on a local copy of a HubSpot-style form. No network:
Gemini is faked."""
import json

import pytest

from bizbot.broker import replies, sign
from test_documents import Desk

FORM = """<html><body><form id="f" onsubmit="event.preventDefault(); document.body.innerHTML = '<h1>Thanks for submitting the form.</h1>'">
<p>To receive the Information Memorandum, complete the form and agree to the confidentiality terms.</p>
<label for="a">First Name*</label><input id="a" required>
<label for="b">Email*</label><input id="b" type="email" required>
<label for="c">Business Experience*</label>
<input id="c" role="combobox" aria-haspopup="listbox" aria-required="true" onclick="lb.style.display='block'">
<ul id="lb" role="listbox" style="display:none">
  <li role="option" onclick="c.value='First Time Buyer'; lb.style.display='none'">First Time Buyer</li>
  <li role="option" onclick="c.value='Experienced Operator'; lb.style.display='none'">Experienced Operator</li>
</ul>
<label for="s">Funding</label><select id="s"><option></option><option>Yes, ready</option><option>Not yet</option></select>
<p>Confidentiality Agreement. 1. The Recipient will keep all Confidential Information confidential. 15. No copying or printing.</p>
<label><input type="checkbox" id="d" required> I agree to the terms of the confidentiality agreement*</label>
<label><input type="checkbox" id="e"> I consent to Seale and Associates to contact me regarding further businesses</label>
<button type="submit">Submit</button>
</form></body></html>"""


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


class SignDesk(Desk):
    def __init__(self):
        super().__init__()
        self.tables.update({"agent_documents": [], "settings": [{"key": "agent_buyer", "value": json.dumps(
            {"name": "Tom Harari", "first_name": "Tom", "email": "tom@example.com", "phone": "0400000000", "experience": "Experienced operator of clinics"})}]})
        self.files = {}

    def patch(self, table, filters, fields):
        for r in self.rows(table, **filters):
            r.update(fields)

    def upload(self, path, data, content_type):
        self.files[path] = data


def desk_with_request(tmp_path, html=FORM):
    db = SignDesk()
    page = tmp_path / "form.html"
    page.write_text(html)
    db.tables["tracking"].append({"business_id": "bsale:1", "stage": "Approached"})
    db.tables["enquiries"].append({"id": 7, "business_id": "bsale:1", "status": "NDA to sign"})
    db.tables["actions"].append({"id": 1, "business_id": "bsale:1", "status": "open", "key": "agent:m1", "title": "Complete the form",
                                 "payload": {"nda_url": page.as_uri(), "sign": {"state": "queued", "requested_by": "Tom"}}})
    return db


def plan(**over):
    answer = {"is_agreement": True, "plain": True, "concerns": [], "notes": ["No copying or printing (clause 15)"],
              "answers": [{"id": "0", "value": "Tom"}, {"id": "1", "value": "tom@example.com"}, {"id": "2", "value": "Experienced Operator"}],
              "tick": ["4", "5"], "missing": []}
    answer.update(over)

    def ask(db, helper, model, prompt, **kw):
        ask.prompt = prompt
        return answer

    return ask


def test_fills_ticks_the_agreement_only_submits_and_moves_the_deal_on(browser, tmp_path):
    db = desk_with_request(tmp_path)
    ask = plan()
    assert sign.run(db, browser, ask, live=True) == 1
    assert "Business Experience" in ask.prompt and "Experienced Operator" in ask.prompt  # the dropdown's choices were read
    action = db.tables["actions"][0]
    assert action["status"] == "done" and action["payload"]["sign"]["state"] == "done"
    assert "No copying" in action["payload"]["sign"]["note"]
    assert db.tables["enquiries"][0]["status"] == "NDA returned"
    assert db.tables["tracking"][0]["stage"] == "NDA signed"
    assert db.tables["agent_documents"][0]["kind"] == "signed nda" and list(db.files.values())[0][:4] == b"%PDF"


def test_the_marketing_box_is_never_ticked(browser, tmp_path):
    fields = [{"id": "4", "type": "checkbox", "label": "I agree to the terms", "required": True, "options": []},
              {"id": "5", "type": "checkbox", "label": "I consent to Seale and Associates to contact me regarding further businesses", "required": False, "options": []}]
    assert sign.checked(fields, {"tick": ["4", "5"]})["tick"] == ["4"]


def test_a_question_tom_s_details_don_t_answer_stops_it(browser, tmp_path):
    db = desk_with_request(tmp_path)
    assert sign.run(db, browser, plan(answers=[{"id": "0", "value": "Tom"}]), live=True) == 0
    note = db.tables["actions"][0]["payload"]["sign"]["note"]
    assert db.tables["actions"][0]["payload"]["sign"]["state"] == "stopped"
    assert "Email" in note and "Business Experience" in note and "Templates" in note
    assert db.tables["actions"][0]["status"] == "open"  # still waiting for Tom
    assert db.tables["enquiries"][0]["status"] == "NDA to sign"


def test_a_dropdown_answer_must_be_one_of_its_choices():
    fields = [{"id": "2", "type": "text", "label": "Business Experience*", "required": True, "options": ["First Time Buyer", "Experienced Operator"]}]
    result = sign.checked(fields, {"answers": [{"id": "2", "value": "Very experienced"}]})
    assert result["answers"] == {} and result["missing"] == ["Business Experience"]


def test_an_agreement_that_isn_t_plain_is_left_for_tom(browser, tmp_path):
    db = desk_with_request(tmp_path)
    sign.run(db, browser, plan(plain=False, concerns=["A $500 fee if you buy without the agent"]), live=True)
    assert "$500 fee" in db.tables["actions"][0]["payload"]["sign"]["note"]
    assert db.tables["tracking"][0]["stage"] == "Approached"


def test_a_security_check_is_left_for_a_person(browser, tmp_path):
    html = FORM.replace("<button", '<iframe src="https://www.google.com/recaptcha/api2/anchor?size=normal" style="width:300px;height:80px"></iframe><button')
    db = desk_with_request(tmp_path, html)
    sign.run(db, browser, plan(), live=True)
    assert "security check" in db.tables["actions"][0]["payload"]["sign"]["note"]


def test_without_tom_s_details_nothing_is_opened(browser, tmp_path):
    db = desk_with_request(tmp_path)
    db.tables["settings"] = []
    sign.run(db, browser, plan(), live=True)
    assert "Tom's details" in db.tables["actions"][0]["payload"]["sign"]["note"]


def test_links_are_kept_only_when_really_in_the_email():
    body = "Here is the link: https://share.hsforms.com/abc\nBook here: https://meetings.hubspot.com/cam"
    reading = {"links": [{"url": "https://share.hsforms.com/abc", "purpose": "nda", "label": "Confidentiality form"},
                         {"url": "https://evil.example/x", "purpose": "nda", "label": "Made up"},
                         {"url": "https://meetings.hubspot.com/cam", "purpose": "booking", "label": "Book a call — Cam"}]}
    found = replies.links(reading, body)
    assert [l["url"] for l in found] == ["https://share.hsforms.com/abc", "https://meetings.hubspot.com/cam"]
    assert "—" not in found[1]["label"]
