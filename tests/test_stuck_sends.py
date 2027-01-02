"""A send the agent couldn't finish becomes Tom's task, and his "I've sent it" is recorded like the Sender's own send."""
from bizbot.broker import agent
from tests.test_replies import FakeDb


class Db(FakeDb):
    def set_status(self, enquiry, status, detail="", story=None, agent=None, title=None, **fields):
        enquiry.update(status=status, detail=detail, **fields)


def stuck_desk():
    db = Db()
    long_title = "Managed Investment Exclusive Dealership arrangement supplying essential products/service into the essential Transport Industry."
    db.tables["businesses"].append({"id": "business2sell:1", "name": long_title, "site": "business2sell", "url": "https://business2sell.example/1"})
    db.tables["tracking"].append({"business_id": "business2sell:1", "stage": "Approached"})
    message = agent.enquiry_message(db.tables["businesses"][0], _buyer(), follow_up=True)
    db.add("enquiries", {"business_id": "business2sell:1", "status": "Needs you", "detail": "The form asks a sum only a person can answer",
                         "follow_ups": 2, "message": message + "\n\n" + "More words. " * 10})
    return db


def _buyer():
    from bizbot.broker.buyer import TEST_BUYER
    return TEST_BUYER


def test_a_stuck_follow_up_becomes_one_task_with_the_message_under_the_sites_limit():
    db = stuck_desk()
    assert agent.stuck_tasks(db) == (1, 0)
    assert agent.stuck_tasks(db) == (0, 0)  # once only
    task = db.tables["actions"][0]
    assert task["key"] == "send:1:2" and task["payload"]["kind"] == "send_form"
    assert task["title"] == "Send follow-up 2 yourself on business2sell" and task["detail"].startswith("The form asks a sum")
    assert len(task["payload"]["message"]) <= 500
    assert task["payload"]["links"][0]["url"] == "https://business2sell.example/1"


def test_toms_sent_it_is_recorded_and_the_note_says_so():
    db = stuck_desk()
    agent.stuck_tasks(db)
    db.tables["actions"][0].update(status="done", decided_at="2026-12-16T06:00:00+00:00")
    assert agent.stuck_tasks(db) == (0, 1)
    enquiry = db.tables["enquiries"][0]
    assert enquiry["status"] == "Sent" and enquiry["sent_at"] == "2026-12-16T06:00:00+00:00"
    assert "Follow-up 2 sent by Tom" in db.tables["tracking"][0]["status_note"]
    assert agent.stuck_tasks(db) == (0, 0)  # recorded once


def test_the_task_closes_itself_when_the_sender_gets_it_through():
    db = stuck_desk()
    agent.stuck_tasks(db)
    db.tables["enquiries"][0]["status"] = "Sent"
    agent.stuck_tasks(db)
    assert db.tables["actions"][0]["status"] == "done"


def test_a_send_stuck_at_sending_for_an_hour_becomes_toms_task_never_a_retry():
    # The Mac log, 16 Dec: runs crashed partway ("browser has been closed") and eight enquiries sat at Sending.
    from bizbot.broker import agent
    db = stuck_desk()
    e = db.tables["enquiries"][0]
    e.update(status="Sending", updated_at="2026-12-16T01:00:00+00:00", detail="")
    agent.stuck_tasks(db)
    assert e["status"] == "Needs you" and "may or may not have gone" in e["detail"]
    task = db.tables["actions"][0]
    assert task["key"].startswith("send:") and "Check the listing first" in task["detail"]


def test_bonza_enquiries_wait_for_tom_to_read_them_and_go_unchanged():
    # Tom, 16 Dec: he reads what goes to Bonza first; every other broker's enquiry goes as before.
    db = stuck_desk()
    db.tables["businesses"].append({"id": "bsale:9", "name": "Cafe", "site": "bsale", "url": "https://bsale.example/9", "seller": "Bonza Business Brokers"})
    db.tables["contacts"] = []
    db.tables.setdefault("settings", [])
    db.tables.setdefault("actions", [])
    bonza = db.add("enquiries", {"business_id": "bsale:9", "status": "Queued", "follow_ups": 0})
    other = db.add("enquiries", {"business_id": "business2sell:1", "status": "Queued", "follow_ups": 0})
    free = agent.held_for_tom(db, [bonza, other], _buyer())
    assert [e["business_id"] for e in free] == ["business2sell:1"]
    task = db.tables["actions"][-1]
    assert task["title"] == "Read the first enquiry to Bonza Business Brokers before it goes" and task["payload"]["message"]
    assert agent.held_for_tom(db, [bonza], _buyer()) == [], "still waiting, one task"
    assert len([a for a in db.tables["actions"] if a["key"].startswith("read_send:")]) == 1
    # Only his own tick is a yes: an agent that closes the task (the tracker thought it was old) sends nothing.
    for closed in ("done", "skipped"):
        task.update(status=closed, decided_by="Agent")
        assert agent.held_for_tom(db, [bonza], _buyer()) == [] and bonza["status"] == "Queued"
        assert task["status"] == "open" and task["decided_by"] is None, "back on his list"
    task.update(status="done", decided_by="Tom")
    assert agent.held_for_tom(db, [bonza], _buyer())[0]["approved_message"] == task["payload"]["message"]
    task["status"] = "skipped"
    agent.held_for_tom(db, [bonza], _buyer())
    assert bonza["status"] == "Stopped"
