"""The general manager keeps the desk honest: one ask per question, Tom's moves followed up, his next step on his list,
and his desk-wide questions answered. It talks to the other agents only through the database."""
import json
from datetime import datetime, timezone

from bizbot.broker import manager
from tests.test_replies import FakeDb

NOW = datetime(2026, 12, 16, 8, 0, tzinfo=timezone.utc)


def desk():
    db = FakeDb()
    db.tables.update({"agent_rules": []})
    db.tables["businesses"] += [{"id": "seek:1", "name": "F45 Training", "site": "seek", "seller": "Kez"},
                                {"id": "cre:2", "name": "T and Z", "site": "commercialrealestate", "seller": "Bonza Broker"}]
    db.tables["tracking"] += [{"business_id": "seek:1", "stage": "Deal analysis"}, {"business_id": "cre:2", "stage": "Approached"}]
    return db


def test_a_newer_decision_replaces_the_older_open_one():
    db = desk()
    for n, at in ((1, "2026-12-14T01:00:00Z"), (2, "2026-12-15T01:00:00Z")):
        db.add("actions", {"business_id": "seek:1", "key": f"decide:{n}", "kind": "ask", "status": "open", "created_at": at,
                           "title": f"Do you want to meet the owner? ({n})", "payload": {"kind": "decide"}})
    assert manager.one_ask_per_question(db, NOW) == 1
    assert [a["status"] for a in db.tables["actions"]] == ["skipped", "open"]
    assert db.tables["actions"][0]["decided_by"] == "Maia"


def test_tom_moving_a_deal_to_passed_asks_the_router_for_the_pass_email_once():
    db = desk()
    db.tables["tracking"][1]["stage"] = "Passed"
    db.tables["mail"].append({"gmail_id": "m1", "business_id": "cre:2", "incoming": True, "sent_at": "2026-12-10T01:00:00Z"})
    db.add("activity", {"business_id": "cre:2", "who": "Tom", "text": "Moved to Passed", "at": "2026-12-16T07:00:00Z"})
    assert manager.after_toms_changes(db, NOW) == 1 and manager.after_toms_changes(db, NOW) == 0
    task = db.tables["actions"][0]
    # In Tom's name, so the task router (which skips the agents' own tasks) hands it to the writer.
    assert task["proposed_by"] == "Tom" and task["status"] == "open" and "Not for us" in task["title"]


def test_when_the_tracker_says_it_waits_on_tom_his_next_step_is_on_his_list():
    db = desk()
    db.tables["tracking"][1].update(waiting_on="tom", where_at="2026-12-16T05:00:00Z",
                                    where_now="The broker Martin rang back. Tom next: Call Martin about the lease.")
    assert manager.toms_next_steps(db, NOW) == 1 and manager.toms_next_steps(db, NOW) == 0
    assert db.tables["actions"][0]["title"] == "Call Martin about the lease"


def test_desk_wide_question_rule_and_deal_task():
    db = desk()
    db.tables["settings"].append({"key": manager.ASKS_KEY, "value": json.dumps([
        {"id": 1, "text": "list the Bonza deals", "by": "Tom", "status": "new"},
        {"id": 2, "text": "never follow up on weekends", "by": "Tom", "status": "new"},
        {"id": 3, "text": "pass on T and Z", "by": "Tom", "status": "new"}])})
    answers = iter([{"kind": "question", "answer": "1 deal: T and Z"}, {"kind": "rule", "rule": "Never follow up on a weekend."},
                    {"kind": "deal_task", "deal": 2, "task": "Pass on T and Z"}])
    prompts = []

    def ask(db_, helper, model, prompt, **kw):
        prompts.append(prompt)
        return next(answers)
    assert manager.desk_asks(db, ask, NOW) == 3
    asks = manager.load_asks(db)
    assert [a["status"] for a in asks] == ["answered", "rule", "task"]
    assert "2. T and Z | Approached" in prompts[0]
    assert db.tables["agent_rules"][0]["rule"] == "Never follow up on a weekend."
    assert db.tables["actions"][0]["business_id"] == "cre:2" and db.tables["actions"][0]["proposed_by"] == "Tom"
    assert manager.desk_asks(db, ask, NOW) == 0


def test_the_broker_from_the_ad_and_toms_contact_note_become_contacts_once():
    # Tom's note, 16 Dec: he typed "Contact BR (Martin) - (08) 6316 3090" into notes by hand.
    from bizbot.broker import manager
    db = FakeDb()
    db.tables["tracking"] = [
        {"business_id": "a", "stage": "Approached", "status_note": "Contact BR (Martin) - (08) 6316 3090"},
        {"business_id": "b", "stage": "Shortlist", "status_note": None},
    ]
    db.tables["businesses"] = [{"id": "a", "seller": "Gold Coast Business Brokers", "phone": "0756196863", "email": None},
                               {"id": "b", "seller": "X", "phone": "0400000000", "email": None}]
    db.tables["contacts"] = [{"business_id": "a", "email": "martin@x.com.au", "phone": "+61 8 6316 3090", "name": "Martin"}]
    db.tables.setdefault("activity", [])
    assert manager.contacts_from_ads(db) == 1, "the ad's broker; Martin is already there by his number"
    assert manager.contacts_from_ads(db) == 0, "once"
    added = [c for c in db.tables["contacts"] if c.get("added_by")]
    assert [(c["name"], c["phone"]) for c in added] == [("Gold Coast Business Brokers", "(07) 5619 6863")]
