"""Maia's check-up: faults become dev tasks once, stuck work is named, and the coder starts only when switched on."""
import json
from datetime import datetime, timezone

from bizbot.broker import checkup
from test_replies import FakeDb

NOW = datetime(2026, 12, 17, 4, 0, tzinfo=timezone.utc)  # noon in Perth


def desk():
    db = FakeDb()
    for t in ("app_log", "enquiries", "mail", "drafts", "link_saves", "settings", "agent_lessons"):
        db.tables.setdefault(t, [])
    return db


def runs(db, who, kinds):
    for n, kind in enumerate(kinds):
        db.tables.setdefault("app_log", []).append({"who": who, "kind": kind, "what": f"{who}: x", "path": "agent",
                                                    "detail": "KeyError: tracker.py:90 in track", "at": f"2026-12-17T0{3 - n}:00:00+00:00"})


def test_an_agent_that_broke_twice_becomes_one_dev_task_and_the_coder_waits_for_the_switch():
    db = desk()
    runs(db, "Deal tracker", ["error", "error", "run"])
    runs(db, "Mail sorter", ["error", "run"])  # once is bad luck, not a fault
    started = []
    out = checkup.check(db, NOW, dispatch=lambda wf, inputs: started.append(inputs) or True)
    assert out == {"problems": 1, "dev_tasks": 1, "coder": None} and not started
    task = checkup._load(db, checkup.TASKS_KEY, [])[0]
    assert task["agent"] == "Deal tracker" and "tracker.py:90" in task["detail"] and task["status"] == "new"
    assert checkup.check(db, NOW, dispatch=lambda *a: True)["dev_tasks"] == 0, "once while it's open"
    db.save("settings", {"key": checkup.CODER_KEY, "value": "on"}, "key")
    out = checkup.check(db, NOW, dispatch=lambda wf, inputs: started.append(inputs) or True)
    assert out["coder"] == task["id"] and started == [{"task": task["id"]}]
    assert checkup.check(db, NOW, dispatch=lambda wf, inputs: started.append(inputs) or True)["coder"] is None, "one at a time"
    prompt = checkup.coder_prompt(db, task["id"])
    assert "Never touch .github/" in prompt and "tracker.py:90" in prompt
    checkup.coder_done(db, task["id"], "success", "https://github.com/x/pull/1", "https://run")
    assert checkup._load(db, checkup.TASKS_KEY, [])[0]["status"] == "pr"


def test_stuck_work_and_a_sleeping_mac_are_named():
    db = desk()
    db.tables["enquiries"] = [{"id": 1, "status": "Queued", "updated_at": "2026-12-17T00:00:00+00:00"},
                              {"id": 2, "status": "Sending", "updated_at": "2026-12-17T01:00:00+00:00"}]
    db.tables["settings"].append({"key": "inbox_agent_at", "value": "2026-12-16T20:00:00+00:00"})
    keys = {p["key"] for p in checkup.problems(db, NOW)}
    assert {"mac_sender", "sending_stuck", "gmail_script"} <= keys
    health = checkup._load(db, checkup.HEALTH_KEY, {})
    assert health == {}  # problems() alone saves nothing
    checkup.check(db, NOW, dispatch=lambda *a: True)
    assert len(checkup._load(db, checkup.HEALTH_KEY, {})["problems"]) == 3


def test_sends_that_keep_breaking_are_named_and_the_mac_is_not_called_asleep():
    # 28 Dec: every send broke for nine hours. Maia only said the Mac may be asleep, then nothing.
    db = desk()
    db.tables["enquiries"] = [{"id": n, "status": "Queued", "updated_at": "2026-12-17T00:00:00+00:00"} for n in (1, 2)]
    runs(db, "Sender", ["error", "error", "error", "run"])
    db.tables["app_log"] += [{"who": "Sender (cloud)", "kind": "run", "what": "Sender (cloud): put 0", "path": "agent", "detail": None,
                              "at": "2026-12-17T03:30:00+00:00"}]
    found = {p["key"].split(":")[0] + ":" + p["agent"]: p["what"] for p in checkup.problems(db, NOW)}
    assert found["broke:Sender"] == "The Mac Sender broke on its last 3 runs, and 2 enquiries are waiting"
    assert "mac_sender:Sender" not in found


def test_a_sender_still_working_through_a_long_queue_is_not_asleep():
    db = desk()
    db.tables["enquiries"] = [{"id": 1, "status": "Queued", "updated_at": "2026-12-17T00:00:00+00:00"}]
    runs(db, "Sender", ["run", "run"])
    assert not [p for p in checkup.problems(db, NOW) if p["agent"] == "Sender"]


def test_a_mac_that_is_off_while_chen_is_away_is_not_a_fault():
    db = desk()
    db.tables["enquiries"] = [{"id": 1, "status": "Queued", "updated_at": "2026-12-17T00:00:00+00:00"}]
    db.tables["settings"].append({"key": "away", "value": json.dumps([{"who": "Chen", "from": "2026-12-15", "until": "2026-12-30"}])})
    assert "mac_sender" not in {p["key"] for p in checkup.problems(db, NOW)}
