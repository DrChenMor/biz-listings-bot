"""No reply after 5 days: the agent queues the enquiry again by itself, then hands the deal to Tom."""
from datetime import datetime, timezone

from bizbot.broker import followups
from test_replies import FakeDb

NOW = datetime(2026, 12, 20, 2, tzinfo=timezone.utc)


def desk():
    db = FakeDb()
    db.tables["tracking"].append({"business_id": "bsale:1", "stage": "Approached", "archived_at": None})
    db.add("enquiries", {"business_id": "bsale:1", "status": "Sent", "sent_at": "2026-12-12T02:00:00Z", "follow_ups": 0})
    return db


def test_no_reply_in_5_days_queues_the_enquiry_again_once():
    db = desk()
    assert followups.run(db, NOW) == (1, 0)
    e = db.tables["enquiries"][0]
    assert e["status"] == "Queued" and e["follow_ups"] == 1
    assert followups.run(db, NOW) == (0, 0)  # queued, not sent yet: nothing more


def test_a_reply_means_no_follow_up():
    db = desk()
    db.tables["mail"].append({"business_id": "bsale:1", "incoming": True, "sent_at": "2026-12-14T01:00:00Z"})
    assert followups.run(db, NOW) == (0, 0)


def test_after_the_second_try_tom_gets_it_once():
    db = desk()
    db.tables["enquiries"][0].update(follow_ups=1, sent_at="2026-12-13T02:00:00Z")
    assert followups.run(db, NOW) == (0, 1)
    assert db.tables["actions"][0]["title"].startswith("No reply after two enquiries")
    assert followups.run(db, NOW) == (0, 0)


def test_tom_s_own_web_enquiry_gets_an_agent_follow_up():
    db = FakeDb()
    db.tables["tracking"].append({"business_id": "bsale:2", "stage": "Approached", "archived_at": None, "approached_on": "2026-12-10"})
    db.tables["businesses"].append({"id": "bsale:2", "site": "bsale", "url": "https://bsale.example/2", "status": "Active"})
    assert followups.run(db, NOW) == (1, 0)
    assert db.tables["enquiries"][0]["follow_ups"] == 1 and db.tables["enquiries"][0]["status"] == "Queued"


def test_not_yet_5_days():
    db = desk()
    assert followups.run(db, datetime(2026, 12, 15, tzinfo=timezone.utc)) == (0, 0)


def test_a_follow_up_enquiry_says_it_is_one():
    from bizbot.broker import agent
    from bizbot.broker.buyer import TEST_BUYER

    business = {"name": "Cafe | Perth", "seller": "Jo Smith", "description": ""}
    assert "following up" in agent.enquiry_message(business, TEST_BUYER, follow_up=True)
    assert "following up" not in agent.enquiry_message(business, TEST_BUYER)
