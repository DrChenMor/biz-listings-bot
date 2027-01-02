"""The agents' exam: the desk put back to how it was, and answers marked by code. Made-up businesses, no network."""
import json

import pytest

from bizbot import exam
from bizbot.exam import Memory, as_it_was, grade, mark, worse

MAIL = {"gmail_id": "m1", "business_id": "bsale:1", "incoming": True, "sent_at": "2026-12-11T01:00:00+00:00", "sender": "Jo Lane <jo@x.example>",
        "subject": "Your enquiry", "body": "The cafe has sold, sorry.", "attachments": [], "thread_id": "t1", "checked": "moved", "plan": {"note": "x"}}


def desk():
    return {
        "businesses": [{"id": "bsale:1", "name": "Cafe", "suburb": "Como", "url": "https://x.example/1"}, {"id": "bsale:2", "name": "Gym", "suburb": "Como"}],
        "tracking": [{"business_id": "bsale:1", "stage": "Passed", "where_now": "Sold", "status_note": "Sold", "archived_at": "2026-12-20T00:00:00+00:00"},
                     {"business_id": "bsale:2", "stage": "Passed", "archived_at": None}],
        "activity": [{"business_id": "bsale:1", "at": "2026-12-12T00:00:00+00:00", "who": "Tom", "text": "Moved to Passed"},
                     {"business_id": "bsale:2", "at": "2026-12-01T00:00:00+00:00", "who": "Tom", "text": "Moved to NDA signed"},
                     {"business_id": "bsale:2", "at": "2026-12-15T00:00:00+00:00", "who": "Tom", "text": "Moved to Passed"}],
        "mail": [MAIL, {**MAIL, "gmail_id": "m2", "sent_at": "2026-12-14T01:00:00+00:00"}],
        "actions": [{"id": 1, "business_id": "bsale:1", "key": "k1", "title": "Call Jo", "status": "done", "created_at": "2026-12-10T00:00:00+00:00",
                     "decided_at": "2026-12-13T00:00:00+00:00", "decided_by": "Tom", "payload": {"closed_why": "sold", "kind": "ask"}},
                    {"id": 2, "business_id": "bsale:1", "key": "k2", "title": "Later", "status": "open", "created_at": "2026-12-13T00:00:00+00:00"}],
        "agent_lessons": [{"id": 1, "business_id": "bsale:1", "at": "2026-12-01T00:00:00+00:00", "answer": "no"}, {"id": 2, "business_id": "bsale:2", "at": "2026-12-30T00:00:00+00:00", "answer": "yes"}],
        "ai_runs": [{"cost_usd": 9}], "enquiries": [{"id": 1, "business_id": "bsale:1", "message": "Is the cafe for sale?"}], "settings": [],
    }


CASE = {"id": "reader-01", "agent": "reader", "why": "sold", "business": "bsale:1", "mail": "m1", "at": "2026-12-11T02:00:00+00:00",
        "tracking": {"stage": "Approached"}, "want": {"kind": "not_available"}}


def test_nothing_from_later_is_on_the_desk():
    raw = desk()
    db = as_it_was(raw, CASE)
    assert [m["gmail_id"] for m in db.rows("mail")] == ["m1"] and db.rows("mail")[0]["checked"] is None and db.rows("mail")[0]["plan"] is None
    task = db.rows("actions")
    assert len(task) == 1 and task[0]["status"] == "open" and task[0]["payload"] == {"kind": "ask"}, "answered later, so open then"
    mine, other = db.rows("tracking", business_id="eq.bsale:1")[0], db.rows("tracking", business_id="eq.bsale:2")[0]
    assert mine["stage"] == "Approached" and mine["where_now"] is None and mine["status_note"] is None and mine["archived_at"] is None
    assert other["stage"] == "NDA signed", "the other deals are at the stage they had then"
    assert [x["id"] for x in db.rows("agent_lessons")] == [2], "his lesson about this deal would give the answer away"
    assert db.rows("ai_runs") == [] and raw == desk(), "and the copy itself is never changed"


def test_the_desk_in_memory_answers_like_the_real_one():
    db = Memory({"t": [{"id": 1, "a": "x", "n": 5, "at": "2026-12-01T00:00:00Z"}, {"id": 2, "a": None, "n": 7, "at": "2026-12-02T00:00:00+00:00"},
                       {"id": 3, "a": "Bsale, WA", "n": 6, "at": None}]})
    ids = lambda **f: [r["id"] for r in db.rows("t", **f)]
    assert ids(a="eq.x") == [1] and ids(a="neq.x") == [3] and ids(a="is.null") == [2] and ids(a="not.is.null") == [1, 3]
    assert ids(a='in.(x,"Bsale, WA")') == [1, 3] and ids(a="not.in.(x)") == [3] and ids(a="ilike.bsale*") == [3] and ids(a="like.bsale*") == []
    assert ids(at="gte.2026-12-02T00:00:00Z") == [2] and ids(order="n.desc", limit="2") == [2, 3] and ids(order="at") == [1, 2, 3]
    with pytest.raises(ValueError):
        ids(a="fts.x")
    db.rows("t")[0]["a"] = "changed"
    assert ids(a="eq.x") == [1], "what an agent does to a row it read stays with the agent"
    db.save("t", {"a": "x", "n": 9}, "a")
    assert db.rows("t", a="eq.x")[0]["n"] == 9 and len(db.rows("t")) == 3
    assert db.claim("t", 1, "open", status="done") is False


def test_answers_are_marked_by_code():
    got = {"kind": "nda", "closed": [4, 5], "text": "Please send the IM", "to": ["jo@x.example"]}
    assert mark(got, {"kind": ["nda", "info"], "says": ["\\bIM\\b", {"field": "to", "pattern": "jo@"}], "never": ["financ"], "not_closed": 6}) == []
    assert len(mark(got, {"kind": "info", "says": ["accounts"], "never": ["send"], "not_closed": 4, "not_kind": "nda"})) == 5
    with pytest.raises(KeyError):
        mark(got, {"stage": "Passed"})


def test_a_question_is_asked_every_time_and_counted():
    answers = iter(["not_available", "other", "not_available"])
    ask = lambda *a, **k: {"kind": next(answers), "summary": "Sold."}
    exam.AT_ONCE, before = 1, exam.AT_ONCE
    try:
        result = exam.run([CASE], desk(), ask, times=3)["reader-01"]
    finally:
        exam.AT_ONCE = before
    assert (result["right"], result["of"], grade(result)) == (2, 3, "shaky")
    assert worse({"a": {"right": 0, "of": 3}, "b": {"right": 2, "of": 3}}, {"a": {"right": 3, "of": 3}, "b": {"right": 3, "of": 3}}) == ["a"]


def test_what_is_printed_never_names_a_business(tmp_path, capsys):
    (tmp_path / "raw").mkdir()
    for table, rows in desk().items():
        (tmp_path / "raw" / f"{table}.json").write_text(json.dumps(rows))
    (tmp_path / "cases.json").write_text(json.dumps([CASE]))
    sold = lambda *a, **k: {"kind": "not_available", "summary": "The cafe has sold."}
    assert exam.main(times=1, ask=sold, home=tmp_path) == 0
    assert exam.main(times=1, ask=lambda *a, **k: {"kind": "info"}, home=tmp_path) == 1, "worse than the kept result"
    out = capsys.readouterr().out
    assert "WORSE than the kept result: reader-01" in out and "cafe" not in out.lower() and "bsale" not in out
    assert "The cafe has sold." not in out and "WRONG" in (tmp_path / "report.md").read_text()


def test_without_the_private_questions_it_says_so(tmp_path, capsys):
    assert exam.main(ask=None, home=tmp_path) == 2 and "aren't in git" in capsys.readouterr().out
