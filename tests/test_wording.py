"""Maia asks Tom about words he keeps taking out of emails. Made-up businesses, no network."""
import json
from datetime import datetime, timezone

import pytest

from bizbot.broker import manager, wording
from tests.test_replies import desk

NOW = datetime(2027, 1, 2, tzinfo=timezone.utc)
ONE = "Hi Jo,\n\nThe NDA is signed.\n\nCould you please send the Information Memorandum and the last few years of financials?\n\nThanks"
TWO = "Hi Jo,\n\nCould you send through the Information Memorandum and the financials for the last few years?\n\nThanks"
CUT = " and the last few years of financials"


def changed(db, n, before, after=None, by="Tom", **more):
    after = after or before.replace(CUT, "").replace(" and the financials for the last few years", "")
    db.add("agent_lessons", {"business_id": f"bsale:{n}", "kind": "reply", "answer": "changed", "before": before, "after": after, "decided_by": by, **more})


def question(db):
    return [json.loads(r["value"]) for r in db.tables["settings"] if r["key"].startswith("wording:")]


def test_the_third_time_he_is_asked_about_the_emails_that_still_say_it():
    db = desk()
    changed(db, 1, ONE)
    changed(db, 2, TWO)
    assert wording.notice(db, NOW) == 0
    changed(db, 3, TWO)
    assert wording.notice(db, NOW) == 1
    q = question(db)[0]
    assert (q["status"], q["words"], q["times"]) == ("open", "the last few years of financials", 3)
    assert {e["key"] for e in q["emails"]} == {"nda_signed", "nda_done"} and all(e["cut"] == CUT for e in q["emails"])
    assert db.tables["templates"] == [], "nothing changes until he says yes"
    assert wording.notice(db, NOW) == 0 and len(question(db)) == 1


@pytest.mark.parametrize("status", ["yes", "no"])
def test_he_is_never_asked_the_same_thing_twice(status):
    db = desk()
    for n in (1, 2, 3, 4):
        changed(db, n, ONE)
    wording.notice(db, NOW)
    row = next(r for r in db.tables["settings"] if r["key"].startswith("wording:"))
    row["value"] = json.dumps({**json.loads(row["value"]), "status": status})
    changed(db, 5, TWO)
    assert wording.notice(db, NOW) == 0 and question(db)[0]["status"] == status


def test_what_does_not_count():
    db = desk()
    changed(db, 1, ONE)
    changed(db, 1, TWO)  # the same business again
    changed(db, 2, ONE, by="Chen")
    changed(db, 3, ONE, ignored=True)  # he said to forget it
    changed(db, 4, ONE, "Not for us, thanks.")  # a new email altogether, not these words
    assert wording.notice(db, NOW) == 0


def test_not_asked_when_he_sends_it_as_often_as_he_cuts_it():
    db = desk()
    for n in (1, 2, 3):
        changed(db, n, ONE)
        db.add("drafts", {"business_id": f"bsale:{n + 10}", "template": "reply", "status": "sent", "outcome": "as_is", "body": TWO})
    assert wording.notice(db, NOW) == 0


def test_a_template_he_fixed_himself_settles_the_question():
    db = desk()
    for n in (1, 2, 3):
        changed(db, n, ONE)
    wording.notice(db, NOW)
    for key in ("nda_signed", "nda_done"):
        db.add("templates", {"key": key, "subject": "x", "body": "Hi,\n\nCould you send the Information Memorandum?"})
    assert wording.notice(db, NOW) == 0 and question(db)[0]["status"] == "settled"


def test_only_the_last_thing_in_a_sentence_that_still_reads_well_without_it():
    assert [c for _, c, _ in wording.last_things(ONE)] == [CUT]
    assert wording.last_things("Please send the lease, the plans and the staff list.") == []
    assert wording.last_things("I could do [day and time] and 3 other days.") == []


def test_maia_does_it_on_her_round():
    db = desk()
    for n in (1, 2, 3):
        changed(db, n, ONE)
    assert manager.run(db, ask=None, now=NOW)["wording"] == 1
