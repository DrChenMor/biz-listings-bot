"""The agents' brain: Tom's rules, his corrections to lessons, and the weekly coach."""
from datetime import datetime, timezone

from bizbot.broker import analyst, brain, replies
from test_replies import FakeDb


def test_each_agent_reads_only_its_own_rules_and_the_shared_ones():
    db = FakeDb()
    db.tables["agent_rules"] += [
        {"agent": "all", "rule": "Never promise a meeting date.", "status": "active", "made_at": "1"},
        {"agent": "Reply writer", "rule": "Sign off with Cheers.", "status": "active", "made_at": "2"},
        {"agent": "Deal analyst", "rule": "Pass on anything under $80K profit.", "status": "active", "made_at": "3"},
        {"agent": "Reply writer", "rule": "An old idea.", "status": "off", "made_at": "4"},
    ]
    text = brain.rules(db, "Reply writer")
    assert "Never promise" in text and "Cheers" in text and "80K" not in text and "old idea" not in text
    assert brain.rules(FakeDb(), "Reply writer") == ""


def test_forgotten_lessons_are_skipped_and_corrections_are_read():
    db = FakeDb()
    db.tables["agent_lessons"] += [
        {"kind": "reply", "answer": "no", "question": "Send the NDA?", "at": "2", "ignored": True},
        {"kind": "reply", "answer": "yes", "question": "Ask for the P&L?", "at": "1", "correction": "Only after the NDA is signed"},
        {"kind": "continue", "answer": "no", "question": "Pass on Yo Fro?", "at": "3", "correction": "I pass on franchises in malls"},
    ]
    writer = replies.lessons(db)
    assert "Send the NDA" not in writer and 'Tom corrected this: "Only after the NDA is signed"' in writer
    assert "franchises in malls" in analyst.lessons(db)


def test_the_coach_proposes_rules_once_a_week_from_new_lessons():
    db = FakeDb()
    now = datetime(2026, 12, 14, tzinfo=timezone.utc)
    for n in range(6):
        db.tables["agent_lessons"].append({"kind": "reply", "answer": "changed", "before": "Kind regards", "after": "Cheers", "at": f"2026-12-1{n}"})
    asked = []

    def ask(db_, helper, model, prompt, **kw):
        asked.append(prompt)
        return {"rules": [{"agent": "Reply writer", "rule": "Sign off with Cheers, not Kind regards.", "why": "changed 6 times"},
                          {"agent": "Nobody", "rule": "A rule for all.", "why": "x"}]}
    assert brain.coach(db, ask, now) == 2
    rules = db.tables["agent_rules"]
    assert rules[0]["status"] == "proposed" and rules[0]["agent"] == "Reply writer" and rules[1]["agent"] == "all"
    rules[0]["made_at"] = "2026-12-13T00:00:00+00:00"
    rules[1]["made_at"] = "2026-12-13T00:00:00+00:00"
    assert brain.coach(db, ask, now) == 0 and len(asked) == 1  # not again within the week
