"""What Tom said happened, and what a bare tick doesn't say (31 Dec: a voicemail became "a first meet is scheduled")."""
import json
from datetime import datetime, timezone

from bizbot.broker import analyst, happened, manager, story, tracker
from test_replies import FakeDb, mail

NOW = datetime(2026, 12, 31, 3, tzinfo=timezone.utc)


def school(note="Called Sam Lee, left a message", by="Tom"):
    db = FakeDb()
    db.tables["businesses"].append({"id": "t:1", "name": "Test School"})
    db.tables["tracking"].append({"business_id": "t:1", "stage": "Documents in", "status_note": note, "status_note_by": by, "status_note_at": "2026-12-30T05:00:00Z"})
    db.tables["evaluations"].append({"business_id": "t:1"})
    db.tables["mail"].append({"gmail_id": "m1", "business_id": "t:1", "incoming": True, "sent_at": "2026-12-28T01:00:00Z", "sender": "Sam Lee <sam@b.example>", "subject": "Docs", "body": "Here you go"})
    return db


def test_a_tick_on_a_call_is_marked_as_only_a_tick():
    db = school()
    db.tables["activity"] += [{"business_id": "t:1", "who": "Tom", "text": "Done: Call Sam Lee: schedule first meet"}, {"business_id": "t:1", "who": "Tom", "text": "Done: Sign the NDA"}]
    text, _ = story.tell(db, "t:1")
    assert "Done: Call Sam Lee: schedule first meet (ticked only" in text and "Done: Sign the NDA (ticked" not in text


def test_the_tracker_never_says_a_meeting_is_booked_without_a_day():
    db = school()
    answer = {"where": "Tom has scheduled a first meet with the owner. Waiting on the broker for the lease.", "waiting_on": "broker", "stage": "First meet",
              "note": "First meet scheduled with owner", "meeting_on": None, "met_owner": False, "meetings": [], "stale": []}
    tracker.run(db, lambda *a, **k: answer)
    t = db.tables["tracking"][0]
    assert t["where_now"] == "Waiting on the broker for the lease." and t["stage"] == "Documents in" and "scheduled" not in t["status_note"]
    db = school()
    tracker.run(db, lambda *a, **k: {**answer, "where": "Tom has scheduled a first meet with the owner.", "meeting_on": "2027-01-08"})
    assert "scheduled a first meet" in db.tables["tracking"][0]["where_now"] and db.tables["tracking"][0]["meeting_on"] == "2027-01-08"


def test_wanting_a_meeting_is_not_a_booked_one():
    for ok in ("Asked for a meeting, not booked yet.", "Tom needs to call to schedule a first meet.", "Waiting for a meeting to be booked.", "No meeting is booked yet."):
        assert not happened.said_booked(ok), ok
    for wrong in ("Tom has scheduled a first meet with the owner.", "The meeting with the owner is booked.", "A first meet has now been arranged."):
        assert happened.said_booked(wrong), wrong


def test_his_try_again_stays_until_they_write():
    db = school()
    db.tables["actions"].append({"id": 5, "business_id": "t:1", "key": "next:a", "status": "open", "proposed_by": "Agent", "title": "Call Sam Lee", "payload": {"kind": "next_step", "due_on": "2027-01-04", "told": {"outcome": "message", "by": "Tom", "at": "2026-12-30T05:00:00Z"}}})
    say = lambda *a, **k: {"where": "x", "waiting_on": "tom", "stale": [{"id": 5, "why": "old"}]}
    tracker.run(db, say)
    assert db.tables["actions"][0]["status"] == "open"
    db.tables["mail"].insert(0, {"gmail_id": "m2", "business_id": "t:1", "incoming": True, "sent_at": "2026-12-31T01:00:00Z", "sender": "Sam Lee <sam@b.example>", "subject": "Re", "body": "Got your message"})
    tracker.run(db, say)
    assert db.tables["actions"][0]["status"] == "skipped"


def test_the_same_call_asked_again_never_replaces_the_one_he_answered():
    db = school()
    told = {"kind": "next_step", "due_on": "2027-01-04", "told": {"outcome": "message", "by": "Tom", "at": "2026-12-30T05:00:00Z"}}
    db.tables["actions"] += [{"id": 1, "business_id": "t:1", "status": "open", "title": "Call Sam Lee", "payload": told}, {"id": 2, "business_id": "t:1", "status": "open", "title": "Call Sam Lee", "payload": {"kind": "next_step"}}]
    assert manager.one_ask_per_question(db, NOW) == 1
    assert [a["status"] for a in db.tables["actions"]] == ["open", "skipped"]


def test_a_dead_number_is_never_asked_for_again():
    db = school()
    db.tables["mail"].clear()
    db.tables["settings"].append({"key": "dead_numbers", "value": json.dumps({"855503090": {"number": "(08) 5550 3090", "by": "Tom", "at": "2026-12-30T05:00:00Z"}})})
    db.tables["contacts"].append({"business_id": "t:1", "name": "Sam Lee", "phone": "(08) 5550 3090"})
    db.tables["tracking"][0].update(waiting_on="tom", where_at=NOW.isoformat(), where_now="No answer yet. Tom next: Call Sam Lee (BR) at +61 8 5550 3090: ask for the lease.")
    assert manager.toms_next_steps(db, NOW) == 1
    assert db.tables["actions"][0]["title"] == "Find another way to reach them: +61 8 5550 3090 doesn't work"
    assert "(08) 5550 3090 (this number doesn't work)" in story.tell(db, "t:1")[0]


def bonza(stage="NDA signed"):
    db = FakeDb()
    db.tables["businesses"].append({"id": "bsale:1", "name": "Cafe in Perth", "seller": "Bonza Business Brokers"})
    db.tables["tracking"].append({"business_id": "bsale:1", "stage": stage})
    db.tables["evaluations"].append({"business_id": "bsale:1", "summary": {"headline": "h"}, "at": "2026-12-10T00:00:00Z"})
    mail(db, sender="Kim <kim@bonzabfs.com.au>", subject="Business profile", body="Attached.", attachments=["Profile.pdf"])
    return db


WRITES = lambda *a, **k: {"questions": ["a?", "b?", "c?"], "email": "Hi Kim,\n\n1. a?\n\nCheers,"}


def test_every_bonza_deal_with_its_documents_read_gets_the_questions_once():
    db = bonza()
    assert analyst.catch_up(db, WRITES, NOW) == 1
    d = db.tables["drafts"][0]
    assert d["question"] == "Send Bonza these 3 questions about Cafe in Perth, or pass?" and d["status"] == "proposed"
    assert analyst.catch_up(db, WRITES, NOW) == 0
    d["status"] = "cancelled"  # Tom took it back: that's his answer
    assert analyst.catch_up(db, WRITES, NOW) == 0


def test_questions_that_already_went_are_never_asked_twice():
    db = bonza("Documents in")
    db.add("drafts", {"business_id": "bsale:1", "template": "Agent reply", "status": "sent", "sent_at": "2026-12-29T01:00:00Z", "question": "Can I send Bonza your questions about Cafe in Perth?"})
    assert analyst.catch_up(db, WRITES, NOW) == 0 and analyst.questions_state(db, "bsale:1") == "sent"
    db = bonza()  # he wrote them himself, in Gmail
    db.tables["mail"].append({"gmail_id": "o", "business_id": "bsale:1", "incoming": False, "sent_at": "2026-12-12T01:00:00Z", "sender": "Tom", "subject": "Re", "body": "Hi Kim, why sell? Who runs it? How long is the lease?"})
    assert analyst.catch_up(db, WRITES, NOW) == 0


def test_other_brokers_and_later_stages_are_left_alone():
    db = bonza("First meet")
    assert analyst.catch_up(db, WRITES, NOW) == 0
    db = bonza()
    db.tables["businesses"][0]["seller"] = "Ray White"
    db.tables["mail"][0]["sender"] = "Jo <jo@rw.example>"
    assert analyst.catch_up(db, WRITES, NOW) == 0


def test_a_number_he_called_dead_before_the_list_existed_is_known_too():
    db = school()
    db.tables["activity"] += [
        {"at": "2026-12-30T04:28:00+00:00", "who": "Tom", "business_id": "b1", "text": "Not needed: Call Sam Lee (BR) at 0400 111 222: ask about it. Why: The phone number is not working, I followed up on the website"},
        {"at": "2026-12-30T04:29:00+00:00", "who": "Tom", "business_id": "b1", "text": "Not needed: Call Kim (BR) at 0400 333 444: ask about it. Why: Already done"},
    ]
    assert happened.dead_numbers(db) == {"400111222"}
