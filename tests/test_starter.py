"""Interested means go: the starter queues the first enquiry, or asks Tom where the agent can't send."""
from datetime import datetime, timezone

from bizbot.broker import starter
from test_replies import FakeDb

NOW = datetime(2026, 12, 15, 2, tzinfo=timezone.utc)


def desk(site="bsale", **business):
    db = FakeDb()
    db.tables["reviews"].append({"business_id": "x:1", "mark": "Interested", "marked_by": "Tom"})
    db.tables["businesses"].append({"id": "x:1", "site": site, "url": "https://site.example/1", "status": "Active",
                                    "kind": "sale", "name": "Cafe", **business})
    return db


def test_interested_on_an_agent_site_queues_the_first_enquiry_once():
    db = desk()
    assert starter.run(db, NOW) == (1, 0)
    e = db.tables["enquiries"][0]
    assert e["status"] == "Queued" and e["asked_by"] == "Agent"
    assert db.tables["tracking"][0]["stage"] == "Shortlist"
    assert starter.run(db, NOW) == (0, 0)


def test_a_site_the_agent_cannot_use_asks_tom_once():
    db = desk(site="SEEK Business")
    assert starter.run(db, NOW) == (0, 1)
    assert db.tables["actions"][0]["title"].startswith("Send the enquiry on SEEK Business")
    assert not db.tables["enquiries"]
    assert starter.run(db, NOW) == (0, 0)


def test_not_when_tom_is_already_in_touch_or_it_moved_on():
    db = desk()
    db.tables["mail"].append({"business_id": "x:1", "incoming": False, "sent_at": "2026-12-01T00:00:00Z"})
    assert starter.run(db, NOW) == (0, 0)
    db = desk()
    db.tables["tracking"].append({"business_id": "x:1", "stage": "Approached", "archived_at": None})
    assert starter.run(db, NOW) == (0, 0)


def test_not_a_copy_or_a_gone_listing():
    assert starter.run(desk(same_as="y:1"), NOW) == (0, 0)
    assert starter.run(desk(status="Removed"), NOW) == (0, 0)


def test_not_when_the_same_business_is_on_the_desk_under_another_listing():
    # Kids Art Studio: Interested on SEEK, already approached on business2sell at another price.
    db = desk(site="SEEK Business", name="Established Kids Art Studio Business – 16 Years")
    db.tables["businesses"].append({"id": "b2s:9", "name": "Established Kids Art Studio Business – 16 Years", "site": "business2sell"})
    db.tables["tracking"].append({"business_id": "b2s:9", "stage": "Approached", "archived_at": None})
    assert starter.run(db, NOW) == (0, 0)
    starter.run(db, NOW)
    notes = [a["text"] for a in db.tables["activity"] if a["business_id"] == "x:1"]
    assert len(notes) == 1 and notes[0].startswith("Already on the desk as its business2sell, Approached listing")


def test_a_business_tom_set_aside_before_is_a_question():
    # Medicolegal: archived in November on CRE, listed again on SEEK at a new price, marked Interested.
    db = desk(site="SEEK Business", name="Leading Independent Medicolegal Consultancy WA", price_text="$8,000,000")
    db.tables["businesses"].append({"id": "cre:9", "name": "Leading Independent Medicolegal Consultancy WA", "site": "CRE", "price_text": "$6,000,000"})
    db.tables["tracking"].append({"business_id": "cre:9", "stage": "Documents in", "archived_at": "2026-11-27"})
    assert starter.run(db, NOW) == (0, 1)
    assert db.tables["actions"][0]["title"].startswith("Approach it again?") and "$6,000,000" in db.tables["actions"][0]["detail"]
    assert starter.run(db, NOW) == (0, 0)
