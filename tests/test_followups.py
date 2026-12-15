"""No reply: the agent queues follow-ups on the desk's schedule by itself, then hands the deal to Tom."""
from datetime import datetime, timezone

from bizbot.broker import followups
from test_replies import FakeDb

NOW = datetime(2026, 12, 20, 2, tzinfo=timezone.utc)


def desk(site="bsale", **tracking):
    db = FakeDb()
    db.tables["tracking"].append({"business_id": "bsale:1", "stage": "Approached", "archived_at": None,
                                  "approached_on": "2026-12-12", **tracking})
    db.tables["businesses"].append({"id": "bsale:1", "site": site, "url": "https://bsale.example/1", "status": "Active", "kind": "sale"})
    db.add("enquiries", {"business_id": "bsale:1", "status": "Sent", "sent_at": "2026-12-12T02:00:00Z", "follow_ups": 0})
    return db


def test_no_reply_in_5_days_queues_follow_up_1_once():
    db = desk()
    assert followups.run(db, datetime(2026, 12, 17, 2, tzinfo=timezone.utc)) == (1, 0)
    e = db.tables["enquiries"][0]
    assert e["status"] == "Queued" and e["follow_ups"] == 1
    assert followups.run(db, NOW) == (0, 0)  # queued, not sent yet: nothing more


def test_not_yet_5_days():
    db = desk()
    assert followups.run(db, datetime(2026, 12, 15, tzinfo=timezone.utc)) == (0, 0)


def test_a_reply_means_no_follow_up():
    db = desk()
    db.tables["mail"].append({"business_id": "bsale:1", "incoming": True, "sent_at": "2026-12-14T01:00:00Z"})
    assert followups.run(db, NOW) == (0, 0)


def test_follow_up_2_on_day_12_counting_tom_s_hand_follow_up():
    # Tom's screenshot: approached 26 days ago, followed up by hand 4 days ago, the desk said "Follow-up 2 is due".
    db = FakeDb()
    db.tables["tracking"].append({"business_id": "bsale:2", "stage": "Approached", "archived_at": None,
                                  "approached_on": "2026-11-19", "followed_up_on": "2026-12-11"})
    db.tables["businesses"].append({"id": "bsale:2", "site": "bsale", "url": "https://bsale.example/2", "status": "Active"})
    assert followups.run(db, datetime(2026, 12, 14, tzinfo=timezone.utc)) == (0, 0)  # only 3 days since Tom's
    assert followups.run(db, datetime(2026, 12, 15, tzinfo=timezone.utc)) == (1, 0)
    e = db.tables["enquiries"][0]
    assert e["status"] == "Queued" and e["follow_ups"] == 2 and e["asked_by"] == "Agent"


def test_after_the_last_follow_up_tom_gets_it_once():
    db = desk()
    db.tables["enquiries"][0].update(follow_ups=3, sent_at="2026-12-10T02:00:00Z")
    assert followups.run(db, NOW) == (0, 1)
    assert db.tables["actions"][0]["title"].startswith("No reply after all the follow-ups")
    assert followups.run(db, NOW) == (0, 0)


def test_a_site_the_agent_cannot_use_stays_tom_s():
    db = desk(site="SEEK Business")
    assert followups.run(db, NOW) == (0, 0)


def test_a_stopped_enquiry_is_not_sent_again():
    db = desk()
    db.tables["enquiries"][0]["status"] = "Needs you"
    assert followups.run(db, NOW) == (0, 0)


def test_tom_s_recent_note_holds_it():
    db = desk(status_note_at="2026-12-18T01:00:00Z")
    assert followups.run(db, NOW) == (0, 0)


def test_a_follow_up_enquiry_says_it_is_one():
    from bizbot.broker import agent
    from bizbot.broker.buyer import TEST_BUYER

    business = {"name": "Cafe | Perth", "seller": "Jo Smith", "description": ""}
    assert "following up" in agent.enquiry_message(business, TEST_BUYER, follow_up=True)
    assert "following up" not in agent.enquiry_message(business, TEST_BUYER)
