"""Tom types a task; the task router hands it to the agent that can do it, or leaves it with Tom saying why."""
from datetime import datetime, timezone

from bizbot.broker import router
from test_replies import FakeDb, desk, mail

NOW = datetime(2026, 12, 14, 6, 0, tzinfo=timezone.utc)


def task(db, title, id_=90):
    if not db.tables["businesses"]:
        db.tables["businesses"].append({"id": "bsale:1", "name": "Talkabout Tours", "site": "SEEK Business", "kind": "sale", "status": "Active"})
    db.tables["actions"].append({"id": id_, "business_id": "bsale:1", "kind": "ask", "title": title, "payload": {},
                                 "proposed_by": "Tom", "status": "open", "created_at": "2026-12-14T05:21:00Z"})
    return db.tables["actions"][-1]


def answers(kind, **extra):
    calls = []

    def ask(db_, helper, model, prompt, **kw):
        calls.append((helper, prompt))
        if helper == "Task router":
            return {"kind": kind, "what": "ask to meet the owner", **extra}
        return {"question": "Can I ask Jo for a meeting with the owner?", "email": "Hi Jo,\n\nCould we meet the owner? [day and time]\n\nCheers,"}
    return ask, calls


def test_an_email_task_goes_to_the_writer_once():
    db = desk("Documents in")
    mail(db, body="Here is the business profile.", attachments=[])
    t = task(db, "Schedule a meeting with the owner")
    ask, calls = answers("email")
    assert router.run(db, ask, NOW)["email"] == 1
    assert db.tables["drafts"][0]["status"] == "proposed" and t["status"] == "open"
    assert any("Schedule a meeting with the owner" in p for h, p in calls if h != "Task router")
    assert router.run(db, ask, NOW)["email"] == 0 and len([c for c in calls if c[0] == "Task router"]) == 1


def test_read_the_documents_again():
    db = desk("Deal bundle")
    db.tables["tracking"][0]["drive_folder_id"] = "folder1"
    db.tables["read_requests"] = []
    t = task(db, "תקרא שוב את המסמכים, הוספתי קובץ")
    assert router.run(db, answers("read_documents")[0], NOW)["read_documents"] == 1
    assert db.tables["read_requests"][0]["business_id"] == "bsale:1" and t["status"] == "done"
    assert "read the Drive folder again" in t["payload"]["closed_why"]


def test_a_meeting_day_goes_on_the_desk_and_moves_the_deal():
    db = desk("Documents in")
    t = task(db, "Meeting with the owner on Thursday 18/12")
    assert router.run(db, answers("meeting_date", day="2026-12-18")[0], NOW)["meeting_date"] == 1
    tr = db.tables["tracking"][0]
    assert tr["meeting_on"] == "2026-12-18" and tr["stage"] == "First meet" and t["status"] == "done"


def test_follow_up_on_a_site_the_agent_can_use_is_queued():
    db = desk("Approached")
    db.tables["tracking"][0].update(approached_on="2026-12-01")
    t = task(db, "Follow up with them")
    db.tables["businesses"][0].update(site="bsale", url="https://bsale.example/1", status="Active", kind="sale")
    assert router.run(db, answers("follow_up")[0], NOW)["follow_up"] == 1
    e = db.tables["enquiries"][-1]
    assert e["status"] == "Queued" and e["follow_ups"] >= 1 and t["status"] == "done"


def test_what_the_agents_cannot_do_stays_with_tom_saying_why():
    db = desk("Documents in")
    t = task(db, "Call the accountant")
    assert router.run(db, answers("none", why_not="it's a phone call")[0], NOW)["none"] == 1
    assert t["status"] == "open" and "can't do this one: it's a phone call" in t["detail"]


def test_tom_passing_always_gets_the_email_even_when_the_model_says_none():
    # T & Z, 16 Dec: the cheap model left "Send an email to pass on this business" with Tom as a decision.
    db = desk("Documents in")
    mail(db, body="Here are the accounts.", attachments=[])
    t = task(db, "Send an email to pass on this business")
    assert router.run(db, answers("none", why_not="a decision to pass")[0], NOW)["email"] == 1
    assert db.tables["drafts"][0]["status"] == "proposed" and "can't do this one" not in (t.get("detail") or "")
    # And the deal leaves his list: one deal stayed at Documents in after its email went.
    assert db.tables["tracking"][0]["stage"] == "Passed"


def test_passing_with_no_broker_to_write_to_still_moves_the_deal_and_closes_the_task():
    db = desk("Approached")
    db.tables["mail"] = []
    t = task(db, "Pass on this one")
    router.run(db, answers("none")[0], NOW)
    assert db.tables["tracking"][0]["stage"] == "Passed" and t["status"] == "done" and not db.tables.get("drafts")


def test_a_task_that_is_not_a_pass_never_moves_the_deal():
    db = desk("Documents in")
    mail(db, body="Here are the accounts.", attachments=[])
    task(db, "Pass on my number to the broker")
    router.run(db, answers("email")[0], NOW)
    assert db.tables["tracking"][0]["stage"] == "Documents in"
