"""What Tom adds for himself, and what he has done, is left alone by every agent."""
from datetime import datetime, timedelta, timezone

from bizbot.broker import followups, manager, router, story, tracker
from test_followups import desk as approached
from test_manager import desk as managed
from test_replies import desk, mail
from test_router import NOW, answers, task


def own(db, title="Call Jo about the lease", id_=90, **more):
    t = task(db, title, id_)
    t["payload"] = {"own": True, **more}
    return t


def test_his_own_task_never_goes_to_the_agents():
    db = desk("Documents in")
    mail(db)
    t = own(db, "Ask Jo for the lease")
    before = dict(t)
    ask, calls = answers("email")
    assert sum(router.run(db, ask, NOW).values()) == 0
    assert calls == [] and db.tables["drafts"] == [] and t == before  # not read, not paid for, not changed


def test_one_he_gives_to_the_agents_still_goes():
    db = desk("Documents in")
    mail(db)
    own(db, id_=90)
    task(db, "Ask Jo for the lease", 91)
    ask, calls = answers("email")
    assert router.run(db, ask, NOW)["email"] == 1 and len(db.tables["drafts"]) == 1


def test_many_of_his_own_never_block_one_for_the_agents():
    db = desk("Documents in")
    mail(db)
    for n in range(30):
        own(db, f"Call number {n}", 100 + n)
    task(db, "Ask Jo for the lease", 91)
    real = db.rows
    # The database gives back only as many rows as were asked for, the oldest first.
    db.rows = lambda table, **f: real(table, **f)[:int(f["limit"])] if f.get("limit") else real(table, **f)
    ask, _ = answers("email")
    assert router.run(db, ask, NOW)["email"] == 1


def test_a_task_he_ticked_while_the_router_was_busy_is_left():
    db = desk("Documents in")
    mail(db)
    task(db, "Ask Jo for the lease", 90)
    second = task(db, "Ask Jo for the P&L", 91)
    good, calls = answers("email")

    def ask(db_, helper, *a, **kw):
        second.update(status="done", decided_by="Tom")  # he does the second one himself meanwhile
        return good(db_, helper, *a, **kw)
    router.run(db, ask, NOW)
    assert len(db.tables["drafts"]) == 1 and second["status"] == "done" and second["payload"] == {}


def test_the_tracker_never_closes_his_own_task_or_reminder():
    db = desk("Documents in")
    mail(db)
    own(db, id_=90)
    # A reminder he set on the website is saved in the agents' name, so it shows on his list.
    db.tables["actions"].append({"id": 91, "business_id": "bsale:1", "key": "again:x", "kind": "ask", "title": "Check on it", "proposed_by": "Agent",
                                 "status": "open", "payload": {"kind": "next_step", "own": True, "due_on": "2027-01-09"}})
    tracker.run(db, lambda *a, **k: {"where": "x", "waiting_on": "tom", "stale": [{"id": 90, "why": "old"}, {"id": 91, "why": "old"}]})
    assert [t["status"] for t in db.tables["actions"]] == ["open", "open"]
    assert "id 90: Call Jo about the lease (Tom's own task" in story.tell(db, "bsale:1")[0]


def test_when_an_agent_asks_the_same_thing_the_agent_s_one_goes():
    for first in ("Tom", "Agent"):
        db = managed()
        other = "Agent" if first == "Tom" else "Tom"
        for n, by in ((1, first), (2, other)):
            db.tables["actions"].append({"id": n, "business_id": "cre:2", "kind": "ask", "status": "open", "title": "Call Martin", "proposed_by": by,
                                         "payload": {"own": True} if by == "Tom" else {"kind": "next_step"}})
        assert manager.one_ask_per_question(db, NOW) == 1
        assert {a["proposed_by"]: a["status"] for a in db.tables["actions"]} == {"Tom": "open", "Agent": "skipped"}


def test_two_of_his_own_with_the_same_words_both_stay():
    db = managed()
    for n in (1, 2):
        db.tables["actions"].append({"id": n, "business_id": "cre:2", "kind": "ask", "status": "open", "title": "Call Martin", "proposed_by": "Tom", "payload": {"own": True}})
    assert manager.one_ask_per_question(db, NOW) == 0


def waits_on_tom(decided="done", by="Tom", hours=1):
    db = managed()
    db.tables["tracking"][1].update(waiting_on="tom", where_at=NOW.isoformat(), where_now="No answer yet. Tom next: Ring Martin for the lease.")
    db.tables["actions"].append({"id": 1, "business_id": "cre:2", "kind": "ask", "status": decided, "title": "Call Martin", "proposed_by": "Agent",
                                 "decided_by": by, "decided_at": (NOW - timedelta(hours=hours)).isoformat(), "payload": {}})
    return db


def test_what_he_did_is_not_asked_again_in_other_words():
    for decided in ("done", "skipped"):
        db = waits_on_tom(decided)
        assert manager.toms_next_steps(db, NOW) == 0 and len(db.tables["actions"]) == 1


def test_a_new_email_or_four_quiet_days_may_bring_a_step():
    db = waits_on_tom()
    db.tables["mail"] += [{"gmail_id": "in", "business_id": "cre:2", "incoming": True, "sent_at": (NOW - timedelta(minutes=30)).isoformat()},
                          {"gmail_id": "out", "business_id": "cre:2", "incoming": False, "sent_at": (NOW - timedelta(minutes=5)).isoformat()}]
    db.tables["mail"].reverse()  # newest first, as the database gives them
    assert manager.toms_next_steps(db, NOW) == 1
    assert manager.toms_next_steps(waits_on_tom(hours=24 * 4 + 1), NOW) == 1


def test_a_task_an_agent_closed_is_not_his_doing():
    assert manager.toms_next_steps(waits_on_tom(by="Agent"), NOW) == 1


DUE = datetime(2026, 12, 20, 2, tzinfo=timezone.utc)


def test_no_follow_up_goes_while_he_has_it_himself():
    db = approached()
    db.tables["actions"].append({"id": 1, "business_id": "bsale:1", "status": "open", "title": "Call the broker", "proposed_by": "Tom", "payload": {"own": True}})
    assert followups.run(db, DUE) == (0, 0)
    db.tables["actions"][0].update(status="done", decided_by="Tom", decided_at="2026-12-19T02:00:00+00:00")  # and for a few days after
    assert followups.run(db, DUE) == (0, 0)
    assert followups.run(db, DUE + timedelta(days=5)) == (1, 0)


def test_a_task_given_to_the_agents_does_not_stop_the_follow_up():
    db = approached()
    db.tables["actions"].append({"id": 1, "business_id": "bsale:1", "status": "open", "title": "Follow up", "proposed_by": "Tom", "payload": {"routed": "follow_up"}})
    assert followups.run(db, DUE) == (1, 0)
