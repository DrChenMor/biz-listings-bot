"""A failed AI answer never loses an email: what was done stays done, the rest is tried again, at most three times, and
then Tom is asked. And trying again never makes a second draft, or writes to a broker Tom has answered himself."""
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from bizbot.broker import AgentError, replies, router, tries
from bizbot.budget import BudgetBlocked
from bizbot.gemini import GeminiError
from test_replies import FakeDb, desk, gemini_says, mail
from test_router import NOW, answers, task

BAD = GeminiError("Gemini's answer wasn't complete (it stopped with MAX_TOKENS).")
DOWN = GeminiError("Google refused the call (HTTP 503).")


class Failing:
    """An AI whose named helper fails with each error in turn, and then answers as usual."""

    def __init__(self, good, helper, *errors):
        self.good, self.helper, self.errors, self.calls = good, helper, list(errors), []

    def __call__(self, db, helper, model, prompt, **kw):
        self.calls.append(helper)
        if helper == self.helper and self.errors:
            raise self.errors.pop(0)
        return self.good(db, helper, model, prompt, **kw)


def dated(db):
    """Drafts get the time they were made, as the real table does."""
    add = db.add

    def with_time(table, row):
        return add(table, {"made_at": datetime.now(timezone.utc).isoformat(), **row} if table == "drafts" else row)
    db.add = with_time
    return db


def kept(db):
    return json.loads(next((r["value"] for r in db.tables["settings"] if r["key"] == tries.KEY), "{}"))


def question(db, **over):
    return mail(db, **{"body": "Happy to help. What would you like to know?", "attachments": [], **over})


ASKS = {"kind": "questions", "summary": "Jo asks what Tom wants to know.", "next_step": "Answer Jo"}


# ---------- a broker's email ----------

@pytest.mark.parametrize("error", [BAD, DOWN, BudgetBlocked("cap"), ValueError("odd"), httpx.ReadTimeout("slow")])
def test_a_draft_that_failed_is_written_on_the_next_run_without_reading_the_email_again(error):
    db = dated(desk())
    question(db)
    ask = Failing(gemini_says(**ASKS), "Reply writer", error)
    replies.run(db, ask)
    assert db.tables["drafts"] == [] and kept(db)
    assert replies.run(db, ask) == 1
    assert len(db.tables["drafts"]) == 1 and kept(db) == {}
    assert ask.calls.count("Reply reader") == 1
    assert len(db.tables["agent_emails"]) == 1 and len(db.tables["actions"]) == 1
    replies.run(db, ask)
    assert len(db.tables["drafts"]) == 1


def test_after_three_bad_answers_it_stops_and_asks_tom():
    db = dated(desk())
    question(db)
    ask = Failing(gemini_says(**ASKS, needs_reply=True), "Reply writer", *[BAD] * 10)
    for _ in range(6):
        replies.run(db, ask)
    assert ask.calls.count("Reply writer") == 3 and kept(db) == {}
    asked = [a for a in db.tables["actions"] if a["key"] == "inbox:m1"]
    assert len(asked) == 1 and "Jo Brooks" in asked[0]["title"] and asked[0]["payload"]["gmail_id"] == "m1"
    assert db.tables["activity"][-1]["state"] == "stuck"


def test_an_email_that_cannot_be_read_stops_after_three_tries_and_goes_to_tom():
    db = dated(desk())
    mail(db)
    ask = Failing(gemini_says(), "Reply reader", *[BAD] * 50)
    for _ in range(48):
        replies.run(db, ask)
    assert ask.calls.count("Reply reader") == 3 and kept(db) == {}
    assert [a["key"] for a in db.tables["actions"]] == ["inbox:m1"]
    assert "couldn't read" in db.tables["agent_emails"][0]["summary"]
    assert db.tables["enquiries"][0]["status"] == "Sent"


def test_google_being_down_does_not_use_up_the_tries_but_ends_after_two_days():
    db = dated(desk())
    question(db)
    ask = Failing(gemini_says(**ASKS), "Reply writer", *[DOWN] * 500)
    start = datetime.now(timezone.utc)
    for n in range(20):
        replies.run(db, ask, start + timedelta(minutes=30 * n))
    assert kept(db) and not [a for a in db.tables["actions"] if a["key"] == "inbox:m1"]
    assert len([a for a in db.tables["activity"] if a["state"] == "working"]) == 1  # said once, not every 30 minutes
    replies.run(db, ask, start + timedelta(hours=49))
    assert kept(db) == {} and [a for a in db.tables["actions"] if a["key"] == "inbox:m1"]


def test_the_budget_never_uses_up_the_tries():
    db = dated(desk())
    question(db)
    ask = Failing(gemini_says(**ASKS), "Reply writer", *[BudgetBlocked("cap")] * 9)
    start = datetime.now(timezone.utc)
    for n in range(9):
        replies.run(db, ask, start + timedelta(days=n))
    assert kept(db) and db.tables["drafts"] == []
    replies.run(db, ask, start + timedelta(days=9))
    assert len(db.tables["drafts"]) == 1


def test_a_draft_that_was_saved_before_the_failure_is_never_written_twice():
    db = dated(desk())
    question(db)
    add = db.add

    def lost_answer(table, row):  # the draft is saved, but the connection drops before the database says so
        made = add(table, row)
        if table == "drafts" and len(db.tables["drafts"]) == 1 and not lost_answer.done:
            lost_answer.done = True
            raise httpx.ReadTimeout("slow")
        return made
    lost_answer.done = False
    db.add = lost_answer
    for _ in range(3):
        replies.run(db, gemini_says(**ASKS))
    assert len(db.tables["drafts"]) == 1 and kept(db) == {}


def test_nothing_is_written_when_tom_answered_the_broker_himself_meanwhile():
    db = dated(desk())
    question(db)
    ask = Failing(gemini_says(**ASKS), "Reply writer", BAD)
    replies.run(db, ask)
    mail(db, gmail_id="out1", incoming=False, sent_at=(datetime.now(timezone.utc) + timedelta(minutes=1)).isoformat())
    replies.run(db, ask)
    assert db.tables["drafts"] == [] and kept(db) == {} and ask.calls.count("Reply writer") == 1


def test_an_email_from_tom_about_something_else_does_not_hide_the_reply():
    db = dated(desk())
    question(db)
    ask = Failing(gemini_says(**ASKS), "Reply writer", BAD)
    replies.run(db, ask)
    mail(db, gmail_id="out1", incoming=False, thread_id="t9", sent_at=(datetime.now(timezone.utc) + timedelta(minutes=1)).isoformat())
    replies.run(db, ask)
    assert len(db.tables["drafts"]) == 1


def test_nothing_is_written_on_a_deal_tom_passed_meanwhile():
    db = dated(desk())
    question(db)
    ask = Failing(gemini_says(**ASKS), "Reply writer", BAD)
    replies.run(db, ask)
    db.tables["tracking"][0]["stage"] = "Passed"
    replies.run(db, ask)
    assert db.tables["drafts"] == [] and kept(db) == {}


def test_an_email_the_sorter_moved_meanwhile_is_dropped_here():
    db = dated(desk())
    question(db)
    ask = Failing(gemini_says(**ASKS), "Reply writer", BAD)
    replies.run(db, ask)
    db.tables["mail"][0]["checked"] = "other"
    replies.run(db, ask)
    assert db.tables["drafts"] == [] and kept(db) == {}


def test_a_failure_after_a_sold_reply_closed_the_enquiry_is_still_finished():
    db = dated(desk())
    mail(db, body="Sorry, it's sold.", attachments=[])
    save, broke = db.save, []

    def once(table, row, key):
        if table == "actions" and not broke:
            broke.append(1)
            raise AgentError("The database refused that (HTTP 503)")
        save(table, row, key)
    db.save = once
    ask = gemini_says(kind="not_available", needs_reply=False)
    replies.run(db, ask)
    assert db.tables["enquiries"][0]["status"] == "Closed" and db.tables["actions"] == []
    replies.run(db, ask)
    assert len(db.tables["actions"]) == 1 and kept(db) == {}


def test_an_empty_email_from_the_writer_counts_as_a_failure():
    db = dated(desk())
    question(db)
    good = gemini_says(**ASKS)
    empty = [1]

    def ask(db_, helper, *a, **kw):
        if helper == "Reply writer" and empty:
            empty.pop()
            return {"question": "Can I send this?", "email": ""}
        return good(db_, helper, *a, **kw)
    replies.run(db, ask)
    replies.run(db, ask)
    assert len(db.tables["drafts"]) == 1


def test_a_run_killed_halfway_is_picked_up_by_the_next():
    db = dated(desk())
    question(db)
    with pytest.raises(KeyboardInterrupt):  # GitHub stops the run: nothing in the code gets to tidy up
        replies.run(db, Failing(gemini_says(**ASKS), "Reply writer", KeyboardInterrupt()))
    replies.run(db, gemini_says(**ASKS))
    assert len(db.tables["drafts"]) == 1 and kept(db) == {}
    assert len(db.tables["agent_emails"]) == 1 and len(db.tables["actions"]) == 1


def test_a_run_killed_while_writing_tom_s_next_step_is_picked_up_too():
    db = signed(dated(desk()))
    with pytest.raises(KeyboardInterrupt):
        replies.after_done(db, Failing(gemini_says(), "Reply writer", KeyboardInterrupt()))
    assert replies.after_done(db, gemini_says()) == 0  # the other job may still be on it
    later = datetime.now(timezone.utc) + timedelta(hours=1)
    assert replies.after_done(db, gemini_says(), later) == 1 and len(db.tables["drafts"]) == 1


def test_two_jobs_at_once_write_tom_s_next_step_once():
    db = signed(dated(desk()))
    good, inside = gemini_says(), []

    def ask(db_, helper, *a, **kw):
        if helper == "Reply writer" and not inside:  # the NDA signer's job starts while this one is writing
            inside.append(replies.after_done(db, good))
        return good(db_, helper, *a, **kw)
    assert replies.after_done(db, ask) == 1
    assert inside == [0] and len(db.tables["drafts"]) == 1


def test_one_failed_draft_does_not_stop_the_next_email():
    db = dated(desk())
    question(db, gmail_id="m1", thread_id="t1")
    question(db, gmail_id="m2", thread_id="t2", at="2026-12-11T02:00:00Z")
    ask = Failing(gemini_says(**ASKS), "Reply writer", BAD)
    replies.run(db, ask)
    assert [d["thread_id"] for d in db.tables["drafts"]] == ["t2"]
    replies.run(db, ask)
    assert sorted(d["thread_id"] for d in db.tables["drafts"]) == ["t1", "t2"]


# ---------- the next email after Tom's tick ----------

def signed(db, **payload):
    mail(db)
    replies.run(db, gemini_says())
    db.tables["actions"][0].update(status="done")
    db.tables["actions"][0]["payload"].update(payload)
    return db


@pytest.mark.parametrize("error", [BAD, DOWN, BudgetBlocked("cap"), httpx.ConnectError("no")])
def test_the_next_step_after_a_tick_survives_a_failure(error):
    db = signed(dated(desk()))
    ask = Failing(gemini_says(), "Reply writer", error)
    assert replies.after_done(db, ask) == 0
    assert replies.after_done(db, ask) == 1
    assert replies.after_done(db, ask) == 0
    assert len(db.tables["drafts"]) == 1


def test_the_next_step_after_a_tick_stops_after_three_tries_and_asks_tom():
    db = signed(dated(desk()))
    ask = Failing(gemini_says(), "Reply writer", *[BAD] * 9)
    for _ in range(6):
        replies.after_done(db, ask)
    assert ask.calls.count("Reply writer") == 3
    assert len([a for a in db.tables["actions"] if a["key"].startswith("write:")]) == 1


def test_the_signed_email_that_goes_by_itself_goes_once_when_the_log_fails():
    db = signed(dated(desk()), nda_url="https://forms.example/nda")
    db.tables["businesses"].append({"id": "bsale:1", "name": "Talkabout Tours"})
    log = db.log
    broke = []

    def once(*a, **kw):
        if "form is signed" in a[1] and not broke:
            broke.append(1)
            raise AgentError("The database refused that (HTTP 503)")
        log(*a, **kw)
    db.log = once
    for _ in range(3):
        replies.after_done(db, gemini_says())
    assert [d["template"] for d in db.tables["drafts"]] == ["nda_done"]


# ---------- a task Tom typed ----------

@pytest.mark.parametrize("error", [BAD, DOWN, BudgetBlocked("cap")])
def test_an_email_tom_asked_for_survives_a_failure(error):
    db = dated(desk("Documents in"))
    mail(db, body="Here is the profile.", attachments=[])
    t = task(db, "Ask for the lease")
    ask = Failing(answers("email")[0], "Reply writer", error)
    router.run(db, ask, NOW)
    assert db.tables["drafts"] == [] and not t["payload"].get("routed")
    router.run(db, ask, NOW)
    router.run(db, ask, NOW)
    assert len(db.tables["drafts"]) == 1 and t["payload"]["helped"]
    assert ask.calls.count("Task router") == 1  # the sorting isn't paid for again


def test_an_email_tom_asked_for_is_his_after_three_tries():
    db = dated(desk("Documents in"))
    mail(db, body="Here is the profile.", attachments=[])
    t = task(db, "Ask for the lease")
    ask = Failing(answers("email")[0], "Reply writer", *[BAD] * 9)
    for _ in range(6):
        router.run(db, ask, NOW)
    assert ask.calls.count("Reply writer") == 3 and t["status"] == "open"
    assert "3 tries" in t["payload"]["why_not"]


def test_a_task_the_router_cannot_read_stops_after_three_tries():
    db = dated(desk("Documents in"))
    t = task(db, "Ask for the lease")
    ask = Failing(answers("email")[0], "Task router", *[BAD] * 99)
    for _ in range(20):
        router.run(db, ask, NOW)
    assert ask.calls.count("Task router") == 3 and t["payload"]["why_not"]


def test_the_check_up_says_when_emails_keep_failing():
    from bizbot.broker import checkup
    db = dated(desk())
    for table in ("app_log", "link_saves", "drafts"):
        db.tables.setdefault(table, [])
    now = datetime(2026, 12, 14, 6, 0, tzinfo=timezone.utc)
    tries.save(db, {"m1|bsale:1": {"failing_since": (now - timedelta(hours=3)).isoformat()},
                    "m2|bsale:1": {"failing_since": (now - timedelta(minutes=30)).isoformat()}})
    found = [p for p in checkup.problems(db, now) if p["key"] == "replies_failing"]
    assert len(found) == 1 and found[0]["what"].startswith("1 broker email has")


def test_the_store_is_empty_when_all_is_well():
    db = FakeDb()
    assert tries.load(db) == {}
    db.tables["settings"].append({"key": tries.KEY, "value": "not json"})
    assert tries.load(db) == {}
