"""The reply reader: brokers' answers, filed by the email copier, read and acted on. No network: Gemini is faked."""
from bizbot.broker import replies
from bizbot.budget import BudgetBlocked


def matches(value, test: str) -> bool:
    op, _, want = test.partition(".")
    text = "" if value is None else str(value).lower()
    if op == "eq":
        return text == want.lower()
    if op == "gte":
        return text >= want.lower()
    if op == "in":
        return text in want.strip("()").lower().split(",")
    if test.startswith("not.in."):
        return text not in test[7:].strip("()").lower().split(",")
    if test == "not.is.null":
        return value is not None
    if test == "is.null":
        return value is None
    raise AssertionError(test)


class FakeDb:
    def __init__(self):
        self.tables = {"settings": [], "enquiries": [], "agent_emails": [], "mail": [], "tracking": [], "actions": [], "drafts": [], "activity": [],
                       "agent_lessons": [], "link_saves": [], "businesses": [], "todo_events": []}

    def rows(self, table, **filters):
        tests = {k: v for k, v in filters.items() if k not in ("select", "order", "limit")}
        return [r for r in self.tables[table] if all(matches(r.get(k), v) for k, v in tests.items())]

    def add(self, table, row):
        self.tables[table].append({"id": len(self.tables[table]) + 1, **row})
        return self.tables[table][-1]

    def save(self, table, row, key):
        keys = key.split(",")
        for r in self.tables[table]:
            if all(r.get(k) == row.get(k) for k in keys):
                r.update(row)
                return
        self.add(table, row)

    def patch(self, table, filters, fields):
        for r in self.rows(table, **filters):
            r.update(fields)

    def change(self, table, row_id, **fields):
        self.patch(table, {"id": f"eq.{row_id}"}, fields)

    def log(self, business_id, text):
        self.add("activity", {"business_id": business_id, "text": text})

    def set_status(self, enquiry, status, detail=""):
        enquiry.update(status=status, detail=detail)
        self.log(enquiry["business_id"], status)


def desk(stage="Approached", style="Short and warm. Sign off Cheers,"):
    db = FakeDb()
    if style:
        db.tables["settings"] += [{"key": "agent_style", "value": style}, {"key": "agent_signature", "value": "Tom Harari\n0400 000 000"}]
    db.add("enquiries", {"business_id": "bsale:1", "status": "Sent", "sent_at": "2026-12-10T02:00:00Z", "message": "Hi, could you send the IM?"})
    db.tables["tracking"].append({"business_id": "bsale:1", "stage": stage})
    return db


def mail(db, gmail_id="m1", sender="Jo Broker <jo@brokers.example>", at="2026-12-11T01:00:00Z", **over):
    row = {"gmail_id": gmail_id, "business_id": "bsale:1", "incoming": True, "sent_at": at, "sender": sender, "subject": "Re: Your enquiry",
           "body": "Thanks Tom, please sign the attached NDA.", "attachments": ["NDA.pdf"], "thread_id": "t1", **over}
    db.tables["mail"].append(row)
    return row


def gemini_says(**answer):
    calls = []

    def ask(db, helper, model, prompt, **kw):
        calls.append((helper, model, prompt))
        if helper == "Reply writer":
            return {"question": "Can I tell Jo you'd love the IM — and ask for a call?",
                    "email": "Hi Jo,\n\nThanks for that — I'll take a look today.\n\nCheers,"}
        return {"kind": "nda", "summary": "Jo sent the NDA to sign.", "next_step": "Sign the NDA", "needs_reply": True, **answer}

    ask.calls = calls
    return ask


def test_an_nda_reply_moves_the_enquiry_on_and_asks_tom_to_sign():
    db = desk()
    mail(db)
    ask = gemini_says()
    assert replies.run(db, ask) == 1
    enquiry = db.tables["enquiries"][0]
    assert enquiry["status"] == "NDA to sign"
    assert db.tables["agent_emails"][0]["kind"] == "nda" and db.tables["agent_emails"][0]["message_id"] == "m1"
    assert db.tables["actions"][0]["title"] == "Sign the NDA and send it back"
    assert db.tables["tracking"][0]["stage"] == "Approached"


def test_a_reply_is_read_once():
    db = desk()
    mail(db)
    ask = gemini_says()
    replies.run(db, ask)
    assert replies.run(db, ask) == 0
    assert len([c for c in ask.calls if c[0] == "Reply reader"]) == 1


def test_documents_move_the_deal_to_documents_in_but_never_back():
    db = desk()
    mail(db, body="IM attached.", attachments=["IM.pdf"])
    replies.run(db, gemini_says(kind="documents", needs_reply=False))
    assert db.tables["tracking"][0]["stage"] == "Documents in"
    assert db.tables["enquiries"][0]["status"] == "Documents in"

    later = desk(stage="First meet")
    mail(later, body="IM attached.")
    replies.run(later, gemini_says(kind="documents", needs_reply=False))
    assert later.tables["tracking"][0]["stage"] == "First meet"


def test_a_smaller_reply_after_documents_does_not_take_the_status_back():
    db = desk()
    db.tables["enquiries"][0]["status"] = "Documents in"
    mail(db)
    replies.run(db, gemini_says(kind="info", needs_reply=False))
    assert db.tables["enquiries"][0]["status"] == "Documents in"


def test_tom_gets_a_proposal_in_his_style_with_a_question_his_signature_and_no_long_dashes():
    db = desk()
    mail(db)
    replies.run(db, gemini_says(kind="questions"))
    draft = db.tables["drafts"][0]
    assert draft["status"] == "proposed" and draft["question"].startswith("Can I tell Jo") and "—" not in draft["question"]
    assert draft["recipients"] == ["jo@brokers.example"] and draft["thread_id"] == "t1"
    assert draft["subject"] == "Re: Your enquiry"
    assert "—" not in draft["body"] and draft["body"].endswith("Cheers,\n\nTom Harari\n0400 000 000")
    assert draft["made_by"] == "Agent"


def test_no_draft_without_tom_s_style_guide():
    db = desk(style=None)
    mail(db)
    replies.run(db, gemini_says())
    assert db.tables["drafts"] == [] and db.tables["agent_emails"]


def test_automatic_mail_and_mail_before_the_enquiry_are_skipped():
    db = desk()
    mail(db, gmail_id="auto", sender="Bsale <noreply@bsale.example>")
    mail(db, gmail_id="old", at="2026-12-01T00:00:00Z")
    assert replies.run(db, gemini_says()) == 0


def test_a_sold_listing_asks_whether_to_pass_and_drafts_nothing():
    db = desk()
    mail(db, body="Sorry, it's under contract.")
    replies.run(db, gemini_says(kind="not_available", needs_reply=True))
    assert db.tables["enquiries"][0]["status"] == "Closed"
    assert "pass" in db.tables["actions"][0]["title"]
    assert db.tables["drafts"] == []


def test_the_budget_stops_the_run_quietly():
    db = desk()
    mail(db)

    def blocked(*a, **kw):
        raise BudgetBlocked("cap")

    assert replies.run(db, blocked) == 0
    assert db.tables["agent_emails"] == []


def test_gemini_tries_the_other_google_door_when_the_key_is_refused(monkeypatch):
    from bizbot import gemini

    class Response:
        def __init__(self, code):
            self.status_code = code

        def json(self):
            return {"ok": True}

    class Http:
        urls = []

        def post(self, url, **kw):
            self.urls.append(url)
            return Response(403 if "generativelanguage" in url else 200)

    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setenv("GEMINI_VIA", "gemini")
    http = Http()
    assert gemini._post("m", {}, http) == {"ok": True}
    assert "aiplatform" in http.urls[-1] and len(http.urls) == 2


def test_one_odd_email_doesn_t_stop_the_others_from_being_read():
    db = desk()
    mail(db, gmail_id="odd", at="2026-12-11T01:00:00Z")
    mail(db, gmail_id="m2", at="2026-12-11T02:00:00Z")
    good = gemini_says(kind="info", summary="Here is the info.")

    def ask(db_, helper, model, prompt, **kw):
        if "m2" not in ask.seen:
            ask.seen.add("m2")
            raise ValueError("odd answer")
        return good(db_, helper, model, prompt, **kw)
    ask.seen = set()

    assert replies.run(db, ask) == 1
    assert [e["message_id"] for e in db.tables["agent_emails"]] == ["m2"]


def test_gemini_s_answer_in_a_list_is_unwrapped(monkeypatch):
    from bizbot import gemini

    class Budget:
        def __init__(self, db): pass
        def check(self, *a): return 0
        def record(self, *a): pass

    monkeypatch.setattr(gemini, "Budget", Budget)
    monkeypatch.setattr(gemini, "_post", lambda *a, **k: {"candidates": [{"content": {"parts": [{"text": '[{"kind": "nda"}]'}]}}]})
    assert gemini.ask(None, "Reply reader", gemini.READ, "hi") == {"kind": "nda"}


def test_an_nda_waits_for_tom_then_the_agent_proposes_the_next_email():
    db = desk()
    mail(db)
    ask = gemini_says()
    replies.run(db, ask)
    assert db.tables["drafts"] == []  # never claims the NDA is signed before it is
    assert replies.after_done(db, ask) == 0
    db.tables["actions"][0]["status"] = "done"  # Tom pressed "I've done it"
    assert replies.after_done(db, ask) == 1
    assert "has now completed" in ask.calls[-1][2]
    assert db.tables["drafts"][0]["status"] == "proposed"
    assert replies.after_done(db, ask) == 0  # once


def test_the_writer_reads_tom_s_past_answers():
    db = desk()
    db.tables["agent_lessons"] += [{"answer": "no", "question": "Can I ask Jo for a meeting?", "note": "too early", "kind": "reply"},
                                   {"answer": "changed", "before": "Hi Jo, cheers", "after": "Hey Jo, thanks", "kind": "reply"}]
    mail(db)
    ask = gemini_says(kind="questions")
    replies.run(db, ask)
    prompt = [c for c in ask.calls if c[0] == "Reply writer"][0][2]
    assert 'NO to "Can I ask Jo for a meeting?" (he said: too early)' in prompt and "Hey Jo, thanks" in prompt


def test_tasks_tom_marked_not_needed_are_lessons_too():
    db = desk()
    db.tables["todo_events"] += [{"event": "skipped", "item_kind": "ask", "title": "Reply to the broker's feedback form"},
                                 {"event": "done", "item_kind": "ask", "title": "Sign the NDA"}]
    text = replies.lessons(db)
    assert 'not needed: "Reply to the broker\'s feedback form"' in text and "Sign the NDA" not in text


def test_linked_documents_are_queued_for_the_deal_s_drive_folder():
    db = desk()
    mail(db, body="Download it here: https://www.dropbox.com/scl/fi/abc/Profile.pdf?dl=0")
    replies.run(db, gemini_says(kind="documents", needs_reply=False,
                                links=[{"url": "https://www.dropbox.com/scl/fi/abc/Profile.pdf?dl=0", "purpose": "documents", "label": "Business Profile"}]))
    assert db.tables["link_saves"][0]["url"].startswith("https://www.dropbox.com") and db.tables["link_saves"][0]["business_id"] == "bsale:1"
