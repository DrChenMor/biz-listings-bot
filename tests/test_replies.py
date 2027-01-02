"""The reply reader: brokers' answers, filed by the email copier, read and acted on. No network: Gemini is faked."""
from datetime import datetime, timezone

from bizbot.broker import replies
from bizbot.budget import BudgetBlocked


def matches(value, test: str) -> bool:
    op, _, want = test.partition(".")
    text = "" if value is None else str(value).lower()
    if op == "eq":
        return text == want.lower()
    if op == "neq":
        return text != want.lower()
    if op == "gte":
        return text >= want.lower()
    if op == "gt":
        return text > want.lower()
    if op == "lt":
        return text < want.lower()
    if op == "in":
        return text in [w.strip('"') for w in want.strip("()").lower().split(",")]
    if op in ("ilike", "like"):
        import fnmatch
        return fnmatch.fnmatch(text, want.lower())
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
                       "agent_lessons": [], "link_saves": [], "businesses": [], "todo_events": [], "evaluations": [], "templates": [], "agent_rules": [], "meeting_notes": [], "debriefs": [], "reviews": [], "read_requests": [], "contacts": []}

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

    def log(self, business_id, text, agent=None, story=None, title=None, state="done"):
        self.add("activity", {"business_id": business_id, "text": text, "agent": agent, "story": story, "state": state})

    def run_log(self, agent, text, ok=True, detail=None):
        self.tables.setdefault("app_log", []).append({"who": agent, "kind": "run" if ok else "error", "what": f"{agent}: {text}",
                                                     "detail": detail, "path": "agent"})

    def set_status(self, enquiry, status, detail="", story=None, agent=None, title=None):
        enquiry.update(status=status, detail=detail)
        self.log(enquiry["business_id"], status, agent=agent, story=story)


def desk(stage="Approached", style="Short and warm. Sign off Cheers,"):
    db = FakeDb()
    if style:
        db.tables["settings"] += [{"key": "agent_style", "value": style}, {"key": "agent_signature", "value": "Tom Harari\n0400 000 000"}]
    db.add("enquiries", {"business_id": "bsale:1", "status": "Sent", "sent_at": "2026-12-10T02:00:00Z", "message": "Hi, could you send the IM?"})
    db.tables["tracking"].append({"business_id": "bsale:1", "stage": stage})
    return db


def mail(db, gmail_id="m1", sender="Jo Brooks <jo@brokers.example>", at="2026-12-11T01:00:00Z", **over):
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


def test_an_email_saying_documents_came_waits_for_the_files_before_the_stage_moves():
    # Tom's note, 16 Dec: deals moved to Documents in with nothing in the folder. The reader moves it once it has read them.
    db = desk()
    mail(db, body="IM attached.", attachments=["IM.pdf"])
    replies.run(db, gemini_says(kind="documents", needs_reply=False))
    assert db.tables["tracking"][0]["stage"] == "Approached"
    assert db.tables["enquiries"][0]["status"] == "Documents in"
    assert db.tables["read_requests"][0]["requested_by"] == replies.EXPECTING_FILES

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


def test_documents_are_the_agents_job_no_task_and_no_reply_for_tom_yet():
    db = desk()
    mail(db, body="Here's the profile: https://www.dropbox.com/s/p.pdf and our feedback form https://forms.example/f")
    ask = gemini_says(kind="documents", needs_reply=True, links=[
        {"url": "https://www.dropbox.com/s/p.pdf", "purpose": "documents", "label": "Business Profile"},
        {"url": "https://forms.example/f", "purpose": "other", "label": "Feedback form"}])
    replies.run(db, ask)
    assert db.tables["actions"] == [] and db.tables["drafts"] == []
    assert db.tables["link_saves"][0]["url"] == "https://www.dropbox.com/s/p.pdf"


def test_an_email_about_another_business_makes_nothing_for_tom():
    db = desk()
    mail(db, body="Would Jacked Supplements interest you?")
    replies.run(db, gemini_says(kind="other_listing", needs_reply=True))
    assert db.tables["actions"] == [] and db.tables["drafts"] == []
    assert db.tables["enquiries"][0]["status"] == "Sent"


def test_the_analyst_gives_tom_one_decision_and_his_choice_leads_to_the_email():
    from bizbot.broker import analyst
    db = desk()
    mail(db, body="Profile attached.")
    db.tables["evaluations"].append({"business_id": "bsale:1"})
    db.tables["agent_lessons"].append({"kind": "continue", "question": "Meet Cafe X?", "answer": "no", "note": "too far from Perth"})
    calls = []

    def ask(db_, helper, model, prompt, **kw):
        calls.append(prompt)
        return {"recommend": "meet", "headline": "A steady homestay business — worth meeting.", "good": ["10 years"], "worries": [],
                "missing": ["the lease"], "meeting_questions": ["Why sell?"], "question": "Do you want to meet the owner of Talkabout?"}
    out = analyst.review(db, "bsale:1", {"verdict": "Worth a closer look", "headline": "h"}, ["f1@x"], ask)
    assert out["recommend"] == "meet" and "—" not in out["headline"]
    assert "Tom passed (too far from Perth)" in calls[0]
    task = db.tables["actions"][0]
    assert task["title"] == "Do you want to meet the owner of Talkabout?" and task["payload"]["kind"] == "decide"
    assert task["payload"]["gmail_id"] == "m1" and db.tables["evaluations"][0]["analysis"]["missing"] == ["the lease"]
    # Tom says "let's meet": the next run proposes the email.
    task.update(status="done", payload={**task["payload"], "decision": "meet"})
    ask2 = gemini_says()
    assert replies.after_done(db, ask2) == 1
    assert "wants to meet the owner" in [c for c in ask2.calls if c[0] == "Reply writer"][0][2]
    assert db.tables["drafts"][0]["status"] == "proposed"


def test_the_writer_starts_from_tom_s_templates_with_his_own_edits():
    db = desk()
    db.tables["templates"].append({"key": "meet", "subject": "{{listing_name}}: catch up?", "body": "G'day {{first_name}},\n\nKeen to meet the owner."})
    db.tables["businesses"].append({"id": "bsale:1", "name": "Talkabout Tours"})
    mail(db, body="What did you think of the profile?")
    ask = gemini_says(kind="questions")
    replies.run(db, ask)
    prompt = [c for c in ask.calls if c[0] == "Reply writer"][0][2]
    assert "G'day Jo,\n\nKeen to meet the owner." in prompt and "Talkabout Tours: catch up?" in prompt
    assert "### interested: Interested" in prompt and "{{" not in prompt.split("Tom's style guide:\n")[0].split("### interested")[1]


def test_the_analyst_asks_nothing_on_a_deal_tom_already_passed():
    from bizbot.broker import analyst
    db = desk(stage="Passed")
    db.tables["evaluations"].append({"business_id": "bsale:1"})
    analyst.review(db, "bsale:1", {"verdict": "Pass", "headline": "h"}, ["x"], lambda *a, **k: {"recommend": "pass", "headline": "No."})
    assert db.tables["actions"] == [] and db.tables["evaluations"][0]["analysis"]["recommend"] == "pass"


def test_a_deal_tom_approached_by_hand_is_read_once_the_broker_writes_and_gets_no_follow_up():
    db = FakeDb()
    db.tables["tracking"].append({"business_id": "bsale:9", "stage": "NDA signed", "archived_at": None})
    now = datetime(2026, 12, 12, 0, 0, tzinfo=timezone.utc)
    assert replies.adopt(db, now) == 0  # no broker email yet
    mail(db, gmail_id="m9", business_id="bsale:9", body="Download the Business Profile: https://www.dropbox.com/scl/fi/x/35484-Profile.pdf", attachments=[])
    db.tables["mail"][-1]["checked"] = None
    assert replies.adopt(db, datetime(2026, 12, 20, tzinfo=timezone.utc)) == 0  # an old email: Tom handled it himself
    assert replies.adopt(db, now) == 1 and replies.adopt(db, now) == 0
    enquiry = db.tables["enquiries"][0]
    assert enquiry["status"] == "Replied" and enquiry["sent_at"] == "2026-12-11T01:00:00Z"
    ask = gemini_says(kind="documents", links=[{"url": "https://www.dropbox.com/scl/fi/x/35484-Profile.pdf", "purpose": "documents", "label": "Business Profile"}])
    db.tables["enquiries"][0]["id"] = 1
    assert replies.run(db, ask) == 1
    assert db.tables["read_requests"][0]["business_id"] == "bsale:9" and db.tables["link_saves"][0]["business_id"] == "bsale:9"


def bonza_desk():
    db = desk(stage="Documents in")
    db.tables["businesses"].append({"id": "bsale:1", "name": "Cafe in Perth", "seller": "Bonza Business Brokers"})
    db.tables["evaluations"].append({"business_id": "bsale:1", "summary": {"verdict": "Worth a closer look", "headline": "h", "lease": "3 years left"},
                                     "files": ["profile.pdf@1"]})
    mail(db, sender="Kim <kim@bonzabfs.com.au>", subject="Business profile", body="Please find the business profile attached.",
         attachments=["Profile.pdf"])
    return db


def test_bonza_gets_specific_questions_first_and_tom_s_yes_sends_them():
    from bizbot.broker import analyst
    db = bonza_desk()
    calls = []

    def ask(db_, helper, model, prompt, **kw):
        calls.append(prompt)
        return {"questions": ["The lease has 3 years left: is there an option to renew?", "Who opens on weekends?", "Why sell now?"],
                "email": "Hi Kim,\n\nThanks for the profile — a few questions:\n1. ...\n\nCheers,",
                "question": "Can I send Bonza these 3 questions about Cafe in Perth?"}
    out = analyst.review(db, "bsale:1", db.tables["evaluations"][0]["summary"], ["profile.pdf@1"], ask)
    assert out["recommend"] == "questions" and len(calls) == 1
    assert "did his homework" in calls[0] and "3 years left" in calls[0] and "motivation" not in calls[0] or "selling" in calls[0]
    draft = db.tables["drafts"][0]
    assert draft["template"] == "Questions" and draft["status"] == "proposed" and draft["recipients"] == ["kim@bonzabfs.com.au"]
    assert draft["subject"] == "Re: Business profile" and "—" not in draft["body"] and draft["body"].endswith("0400 000 000")
    assert db.tables["actions"] == []  # Tom's one task is the email, not a decision yet
    # Read again before Tom says yes: no second email, no task.
    assert analyst.review(db, "bsale:1", {"verdict": "v"}, ["x"], ask)["recommend"] == "waiting" and len(calls) == 1


def test_bonza_s_answers_go_to_the_analyst_who_gives_tom_the_decision():
    db = bonza_desk()
    db.add("drafts", {"business_id": "bsale:1", "template": "Questions", "status": "sent", "sent_at": "2026-12-12T01:00:00Z"})
    db.add("agent_emails", {"enquiry_id": 1, "message_id": "m1", "direction": "in"})  # the profile, read before
    mail(db, gmail_id="m2", sender="Kim <kim@bonzabfs.com.au>", at="2026-12-13T01:00:00Z", subject="Re: Business profile",
         body="1. Yes, a 5 year option. 2. The owner. 3. Retiring.", attachments=[])
    prompts = []

    def ask(db_, helper, model, prompt, **kw):
        prompts.append((helper, prompt))
        if helper == "Reply reader":
            return {"kind": "info", "summary": "Kim answered Tom's questions.", "next_step": "Decide", "needs_reply": True}
        return {"recommend": "meet", "headline": "Answers fit.", "question": "Do you want to meet the owner of Cafe in Perth?"}
    replies.run(db, ask)
    helpers = [h for h, _ in prompts]
    assert helpers == ["Reply reader", "Deal analyst"]  # no reply drafted: the analyst decides with Tom
    assert "answered Tom's questions" in prompts[1][1]
    task = [a for a in db.tables["actions"] if a["payload"].get("kind") == "decide"][0]
    assert task["title"] == "Do you want to meet the owner of Cafe in Perth?"


def test_other_brokers_go_straight_to_the_meeting_question():
    from bizbot.broker import analyst
    db = desk(stage="Documents in")
    db.tables["businesses"].append({"id": "bsale:1", "name": "Cafe", "seller": "Ray White"})
    db.tables["evaluations"].append({"business_id": "bsale:1"})
    mail(db)
    out = analyst.review(db, "bsale:1", {"verdict": "v", "headline": "h"}, ["x"], lambda *a, **k: {"recommend": "meet", "headline": "ok"})
    assert out["recommend"] == "meet" and db.tables["drafts"] == []


def test_a_brokers_homepage_is_never_the_nda_link():
    # Tom's note, 16 Dec: the NDA task opened sunsetbrokers.com.au; the form was behind the email's button.
    body = "Please complete the agreement: http://sunsetbrokers.com.au\n\nLinks in the email:\nComplete the agreement: https://forms.sunset.example/nda?id=9"
    reading = {"links": [{"url": "http://sunsetbrokers.com.au", "purpose": "nda"}, {"url": "https://forms.sunset.example/nda?id=9", "purpose": "nda"}]}
    assert [l["url"] for l in replies.links(reading, body)] == ["https://forms.sunset.example/nda?id=9"]
    db = desk()
    mail(db, body="Please complete the agreement: http://sunsetbrokers.com.au", attachments=[])
    replies.run(db, gemini_says(kind="nda", links=[{"url": "http://sunsetbrokers.com.au", "purpose": "nda"}]))
    task = db.tables["actions"][0]
    assert "use the button in the email" in task["title"] and "nda_url" not in task["payload"]


def signed_on_a_link(**over):
    db = desk()
    db.tables["businesses"] = [{"id": "bsale:1", "name": "Test Cleaning"}]
    m = mail(db, attachments=[], **over)
    db.add("actions", {"business_id": "bsale:1", "key": "agent:m1", "kind": "ask", "proposed_by": "Agent", "status": "done",
                       "payload": {"kind": "nda", "gmail_id": "m1", "thread_id": "t1", "nda_url": "https://forms.example/nda"}})
    return db, m


def test_a_form_signed_on_a_link_tells_the_broker_by_itself_once():
    # Tom, 28 Dec: "it shouldn't ask me that, it should do it automatically".
    db, _ = signed_on_a_link()
    ask = gemini_says()
    assert replies.after_done(db, ask) == 1
    d = db.tables["drafts"][0]
    assert (d["status"], d["send"], d["recipients"], d["thread_id"]) == ("queued", True, ["jo@brokers.example"], "t1")
    assert d["body"].startswith("Hi Jo,\n\nThe confidentiality agreement for Test Cleaning is signed.") and d["body"].endswith("Thanks,\nTom")
    assert ask.calls == []  # his fixed words, no AI
    assert replies.after_done(db, ask) == 0 and len(db.tables["drafts"]) == 1


def test_tom_is_asked_first_when_he_already_wrote_or_nobody_reads_the_address():
    db, _ = signed_on_a_link()
    db.tables["mail"].append({"gmail_id": "out", "business_id": "bsale:1", "incoming": False, "sent_at": "2026-12-11T05:00:00Z", "sender": "Tom", "subject": "Re", "body": "Signed it"})
    replies.after_done(db, gemini_says())
    assert [d["status"] for d in db.tables["drafts"]] == ["proposed"]
    db, _ = signed_on_a_link(sender="Forms <no-reply@forms.example>")
    replies.after_done(db, gemini_says())
    assert not any(d.get("send") for d in db.tables["drafts"])


def test_the_reply_writer_never_gets_the_two_signed_nda_emails():
    assert "nda_signed" not in replies.templates(desk(), {}, {}, {}) and "nda_done" not in replies.templates(desk(), {}, {}, {})
