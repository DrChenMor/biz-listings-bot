"""Maia's morning note: real counts, a kind opening, the week's Not right list on Mondays, and nothing while Tom is away."""
import json
from datetime import datetime, timezone

from bizbot.broker import away, morning
from tests.test_replies import FakeDb

MONDAY_7AM = datetime(2026, 12, 20, 23, 0, tzinfo=timezone.utc)  # Monday 21 Dec, 7am in Perth


def desk():
    db = FakeDb()
    db.tables["businesses"] += [{"id": "cre:2", "name": "T and Z"}, {"id": "seek:1", "name": "F45 Training"}]
    db.tables["tracking"] += [{"business_id": "cre:2", "stage": "Passed", "display_name": "T & Z Bar"}, {"business_id": "seek:1", "stage": "Approached"}]
    db.add("activity", {"business_id": "cre:2", "who": "Tom", "text": "Moved to Passed", "at": "2026-12-20T03:00:00+00:00"})
    db.add("todo_events", {"by": "Tom", "event": "done", "business_id": "seek:1", "at": "2026-12-20T04:00:00+00:00"})
    db.add("actions", {"business_id": "seek:1", "status": "open", "payload": {"kind": "next_step"}})
    db.add("agent_lessons", {"business_id": "seek:1", "kind": "Deal tracker", "answer": "no", "question": "The stage: NDA signed",
                             "note": "no NDA yet", "at": "2026-12-19T02:00:00+00:00"})
    return db


def maia(**said):
    seen = []

    def ask(db, helper, model, prompt, **kw):
        seen.append(prompt)
        return said
    return ask, seen


def test_the_morning_note_counts_what_happened_and_opens_kindly():
    db = desk()
    ask, seen = maia(line="You closed out T & Z cleanly — nice.")
    assert "Not right" in morning.run(db, ask, MONDAY_7AM)
    note = json.loads(db.tables["settings"][0]["value"])
    assert note["tom"] == {"tasks": 1, "emails": 0, "moved": ["T & Z Bar to Passed"]}
    assert note["needs"]["deals"] == [{"id": "seek:1", "name": "F45 Training", "tasks": 1}]
    assert "—" not in note["opening"]["line"] and '"tasks done": 1' in seen[0] and '"deals moved to Passed": 1' in seen[0]
    assert (note["opening"]["quote"], note["opening"]["by"]) in morning.QUOTES
    assert note["review"][0]["agent"] == "Deal tracker" and note["review"][0]["why"] == "no NDA yet"
    # Once a day.
    assert morning.run(db, ask, MONDAY_7AM) == "nothing new" and len(seen) == 1


def test_no_note_while_tom_is_away_and_the_first_one_back_covers_the_time_away():
    db = desk()
    db.tables["settings"].append({"key": away.KEY, "value": json.dumps([{"who": "Tom", "from": "2026-12-14", "until": "2026-12-21"}])})
    ask, _ = maia(quote="q", by="b", line="l")
    assert "away until 21 Dec" in morning.run(db, ask, MONDAY_7AM)
    tuesday = datetime(2026, 12, 21, 23, 0, tzinfo=timezone.utc)
    morning.run(db, ask, tuesday)
    note = morning.load(db)
    assert note["back"] is True and note["since"].startswith("2026-12-14")


def test_a_broken_model_still_gives_a_kind_start():
    db = desk()

    def broken(*a, **kw):
        raise RuntimeError("no")
    morning.run(db, broken, MONDAY_7AM)
    opening = morning.load(db)["opening"]
    assert opening["line"] == morning.FALLBACK["line"] and (opening["quote"], opening["by"]) in morning.QUOTES


def test_chen_away_holds_nothing():
    db = desk()
    db.tables["settings"].append({"key": away.KEY, "value": json.dumps([{"who": "Chen", "from": "2026-12-14", "until": "2026-12-31"}])})
    assert away.holding(db, MONDAY_7AM) is None


def test_a_planned_task_counts_from_its_own_day():
    db = desk()
    db.add("actions", {"business_id": "cre:2", "status": "open", "payload": {"due_on": "2026-12-21"}})  # today in Perth, not yet in UTC
    db.add("actions", {"business_id": "cre:2", "status": "open", "payload": {"due_on": "2026-12-22"}})
    needs = morning.facts(db, datetime(2026, 12, 19, tzinfo=timezone.utc), MONDAY_7AM)["needs"]
    assert needs["tasks"] == 2 and {d["id"]: d["tasks"] for d in needs["deals"]} == {"seek:1": 1, "cre:2": 1}
