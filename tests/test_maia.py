"""Maia answering Tom: she plans, reads the deals he means, and a second reader checks the answer (28 Dec)."""
import json
from datetime import datetime, timedelta, timezone

import pytest

from bizbot import gemini
from bizbot.broker import maia, manager
from bizbot.budget import BudgetBlocked
from tests.test_manager import desk as base_desk

NOW = datetime(2026, 12, 29, 2, 0, tzinfo=timezone.utc)


def desk():
    db = base_desk()
    db.tables["businesses"][-1]["name"] = "Corner Bakery"
    return db


def asked(*texts, **more):
    db = desk()
    db.tables["settings"].append({"key": manager.ASKS_KEY, "value": json.dumps(
        [{"id": n, "text": t, "by": "Tom", "status": "new", **more} for n, t in enumerate(texts, 1)])})
    return db


class Model:
    """Answers in turn, and keeps every prompt. An exception in the list is raised."""
    def __init__(self, *answers):
        self.answers, self.prompts = list(answers), []

    def __call__(self, db, helper, model, prompt, **kw):
        self.prompts.append(prompt)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def plan(*parts):
    return {"parts": list(parts)}


def test_a_question_opens_the_deal_and_the_answer_is_checked():
    db = asked("what did the broker say about the lease?")
    db.tables["mail"].append({"gmail_id": "m1", "business_id": "cre:2", "incoming": True, "sent_at": "2026-12-20T01:00:00Z",
                              "sender": "Sam <sam@example.com>", "subject": "Lease", "body": "The lease runs to 2029.", "checked": "this"})
    model = Model(plan({"kind": "question", "question": "What did the broker of Corner Bakery say about the lease?", "look": [2, 99]}),
                  {"answer": "It runs to 2029.", "deals": [2]}, {"wrong": []})
    assert manager.desk_asks(db, model, NOW) == 1
    done = manager.load_asks(db)[0]
    assert done["status"] == "answered" and done["deals"] == ["cre:2"] and done["looked"] == {"deals": 1, "emails": 1, "checked": True, "fixed": 0}
    # The step that can start things never sees a broker's email; the steps that read it can't start anything.
    assert "The lease runs to 2029." not in model.prompts[0] and "The lease runs to 2029." in model.prompts[1] and "The lease runs to 2029." in model.prompts[2]
    assert "2. Corner Bakery | Approached" in model.prompts[0] and "broker last wrote 2026-12-20" in model.prompts[0]


def test_what_the_checker_finds_wrong_is_fixed_before_tom_sees_it():
    db = asked("how many are with the broker?")
    model = Model(plan({"kind": "question", "question": "How many?"}), {"answer": "2 deals"}, {"wrong": [{"claim": "2 deals", "fix": "1 deal"}]}, {"answer": "1 deal"})
    manager.desk_asks(db, model, NOW)
    done = manager.load_asks(db)[0]
    assert done["answer"] == "1 deal" and done["looked"]["fixed"] == 1 and "1 deal" in model.prompts[3]


def test_an_answer_nobody_checked_does_not_say_it_was():
    db = asked("how many?")
    manager.desk_asks(db, Model(plan({"kind": "question"}), {"answer": "2"}, gemini.GeminiError("busy")), NOW)
    assert manager.load_asks(db)[0]["looked"]["checked"] is False


def test_one_message_can_hold_a_rule_and_a_job():
    db = asked("never follow up on weekends, and pass on Corner Bakery")
    model = Model(plan({"kind": "rule", "rule": "Never follow up on a weekend."}, {"kind": "deal_task", "deals": [2], "task": "Pass on Corner Bakery"}))
    manager.desk_asks(db, model, NOW)
    assert db.tables["agent_rules"][0]["rule"] == "Never follow up on a weekend."
    # In Tom's name, so the task router hands it to the agent that can do it.
    assert db.tables["actions"][0]["business_id"] == "cre:2" and db.tables["actions"][0]["proposed_by"] == "Tom"
    assert "Every agent follows this" in manager.load_asks(db)[0]["answer"] and "**Corner Bakery**" in manager.load_asks(db)[0]["answer"]


def test_a_single_rule_and_a_single_job_keep_their_links():
    db = asked("never on weekends", "pass on Corner Bakery")
    manager.desk_asks(db, Model(plan({"kind": "rule", "rule": "Never on a weekend."}), plan({"kind": "deal_task", "deals": [2], "task": "Pass"})), NOW)
    asks = manager.load_asks(db)
    assert [a["status"] for a in asks] == ["rule", "task"] and asks[1]["business_id"] == "cre:2"


def many_deals(db):
    for n in range(3, 10):
        db.tables["businesses"].append({"id": f"x:{n}", "name": f"Deal {n}"})
        db.tables["tracking"].append({"business_id": f"x:{n}", "stage": "Approached"})


@pytest.mark.parametrize("word, handed", [("yes", 7), ("no", 0)])
def test_a_job_on_many_deals_waits_for_his_yes(word, handed):
    db = asked("follow up with all of them", word)
    many_deals(db)
    job = plan({"kind": "deal_task", "deals": list(range(3, 10)), "task": "Follow up"})
    listing, order = manager.desk(db)
    asks = manager.load_asks(db)
    maia.reply(db, asks[0], asks, listing, order, Model(job), NOW)
    assert db.tables["actions"] == [] and "7 deals" in asks[0]["answer"] and asks[0]["status"] == "answered"
    asks[0]["answered_at"] = NOW.isoformat()
    maia.reply(db, asks[1], asks, listing, order, Model(plan({"kind": word})), NOW)
    assert len(db.tables["actions"]) == handed


def test_an_old_yes_starts_nothing():
    db = asked("follow up with all of them", "yes")
    asks = manager.load_asks(db)
    asks[0].update(status="answered", answer="Shall I?", confirm={"task": "Follow up", "deals": ["cre:2"]}, answered_at=(NOW - timedelta(days=5)).isoformat())
    listing, order = manager.desk(db)
    maia.reply(db, asks[1], asks, listing, order, Model(plan({"kind": "yes"})), NOW)
    assert db.tables["actions"] == [] and "Say it another way" in asks[1]["answer"]


def test_she_remembers_the_last_messages():
    db = asked("which one is with the broker?", "and what stage is it?")
    model = Model(plan({"kind": "question"}), {"answer": "Corner Bakery"}, {"wrong": []}, plan({"kind": "question"}), {"answer": "Approached"}, {"wrong": []})
    manager.desk_asks(db, model, NOW)
    assert "Maia: Corner Bakery" in model.prompts[3]


def test_a_message_typed_while_she_was_thinking_is_kept():
    db = asked("how many?")

    class Typing(Model):
        def __call__(self, *a, **kw):
            asks = manager.load_asks(db)
            if len(asks) == 1:
                manager.save_asks(db, asks + [{"id": 2, "text": "one more thing", "by": "Tom", "status": "new"}])
            return super().__call__(*a, **kw)
    manager.desk_asks(db, Typing(plan({"kind": "question"}), {"answer": "2"}, {"wrong": []}), NOW)
    assert [a["status"] for a in manager.load_asks(db)] == ["answered", "new"]


def test_a_job_already_handed_over_is_not_done_again_when_the_budget_stops_her():
    db = asked("pass on Corner Bakery, and how many are left?")
    manager.desk_asks(db, Model(plan({"kind": "deal_task", "deals": [2], "task": "Pass"}, {"kind": "question"}), BudgetBlocked("cap")), NOW)
    assert manager.load_asks(db)[0]["status"] == "answered" and len(db.tables["actions"]) == 1
    db = asked("how many?")
    with pytest.raises(BudgetBlocked):
        manager.desk_asks(db, Model(BudgetBlocked("cap")), NOW)
    assert manager.load_asks(db)[0]["status"] == "new"
    assert manager.answer_first(db, Model(BudgetBlocked("cap")), NOW) is None


def test_she_says_so_when_she_cannot_tell():
    db = asked("pass on it")
    manager.desk_asks(db, Model(plan({"kind": "unclear", "ask": "Which one: The Gym or Corner Bakery?"})), NOW)
    assert manager.load_asks(db)[0]["answer"] == "Which one: The Gym or Corner Bakery?" and db.tables["actions"] == []


def test_she_knows_which_page_he_typed_from():
    def prompt(**more):
        model = Model(plan({"kind": "unclear", "ask": "Which one?"}))
        manager.desk_asks(asked("what's next here?", **more), model, NOW)
        return model.prompts[0].rsplit("The new message", 1)[1]
    assert prompt(here={"page": "Pipeline", "business": "cre:2"}) == ", from Tom (typed on the page of deal 2, Corner Bakery): what's next here?"
    assert "isn't on the desk yet" in prompt(here={"page": "Find", "business": "cre:404"})
    assert prompt(here={"page": "Lessons"}) == ", from Tom (typed on the Lessons page): what's next here?"
    assert prompt() == ", from Tom: what's next here?"  # a message from before the desk kept it


def test_a_task_for_himself_is_kept_from_the_agents():
    db = asked("remind me to call the bakery on Friday")
    manager.desk_asks(db, Model(plan({"kind": "own_task", "deals": [2], "task": "Call Corner Bakery", "day": "2099-01-02"})), NOW)
    task = db.tables["actions"][0]
    assert task["payload"] == {"own": True, "due_on": "2099-01-02"} and task["title"] == "Call Corner Bakery" and task["status"] == "open"
    said = manager.load_asks(db)[0]["answer"]
    assert "own list" in said and "Fri 2 Jan" in said and "leave it alone" in said
