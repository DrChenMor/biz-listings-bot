"""What the exam's first run found wrong (2 Jan 2027), each with its fix. Made-up businesses; Gemini is faked."""
from datetime import date

import pytest

from bizbot.broker import replies, secretary, sorter, story, tracker
from tests.test_replies import desk, gemini_says, mail


@pytest.mark.parametrize("sender,first", [
    ("Jo Lane", "Jo"), ("Jo Lane - Sunny Business Brokers", "Jo"), ("Jo Lane from Lane & Associates", "Jo"), ("Jo O'Neil / Sunny Sales", "Jo"),
    ("Sunny Enquiry", ""), ("The Sunny Team", ""), ("Sunny Business Sales Admin", ""), ("jo@x.example", ""), ("", ""),
])
def test_a_companys_inbox_has_no_first_name(sender, first):
    assert replies.first_name(sender) == first


def test_hi_there_becomes_hi():
    assert replies.greeting("Hi there,\n\nThanks.") == "Hi,\n\nThanks." and replies.greeting("Hi Jo,\n\nHi there, all.") == "Hi Jo,\n\nHi there, all."


def test_a_task_s_email_goes_to_the_broker_who_wrote_about_this_deal():
    db = desk(stage="Documents in")
    mail(db, "m1", sender="Ana Ray <ana@brokers.example>", checked="this")
    mail(db, "m2", sender="Lee Fox <lee@brokers.example>", checked="other")
    db.tables["mail"].reverse()  # the newest first, as the database gives them
    assert replies.last_from_broker(db, "bsale:1")["gmail_id"] == "m1"
    replies.email_for_task(db, {"id": 1, "business_id": "bsale:1", "title": "Ask for a meeting"}, "ask for times", gemini_says())
    assert db.tables["drafts"][0]["recipients"] == ["ana@brokers.example"]


def test_an_email_with_questions_is_given_them():
    db = desk(stage="Documents in")
    mail(db, checked="this")
    db.add("evaluations", {"business_id": "bsale:1", "summary": {"questions": ["Who runs it?"]}, "analysis": {"meeting_questions": ["Is the lease long?", "Who stays?"]}})
    ask = gemini_says()
    replies.email_for_task(db, {"id": 1, "business_id": "bsale:1", "title": "Send the broker our questions"}, "ask them", ask)
    assert "1. Is the lease long? 2. Who stays?" in ask.calls[0][2]


def test_after_the_nda_only_the_information_memorandum_is_asked_for():
    assert "Don't ask for the financials" in replies.DONE_STEP["nda"]


def _track(db, answer):
    text, facts = story.tell(db, "bsale:1")
    tracker.track(db, "bsale:1", text, facts, tracker.stamp(facts), lambda *a, **k: {"where": "x", "waiting_on": "tom", **answer}, date(2026, 12, 15))
    return db.tables["tracking"][0]


@pytest.mark.parametrize("who,kind,stage", [
    ("Ray Hale", "meeting", "Documents in"), ("the broker", "meeting", "Documents in"), ("Ray Hale", "call", "Documents in"),
    ("the owner", "first meet", "First meet"), ("Ray Hale and the owner", "meeting", "First meet"), ("the seller", "call", "First meet"),
])
def test_a_catch_up_with_the_broker_is_not_a_first_meet(who, kind, stage):
    db = desk(stage="Documents in")
    mail(db, checked="this")
    db.add("contacts", {"business_id": "bsale:1", "name": "Ray Hale", "role": "Broker"})
    t = _track(db, {"stage": "First meet", "meeting_on": "2026-12-16", "meetings": [{"day": "2026-12-16", "time": "10:00", "kind": kind, "with": who}]})
    assert t["stage"] == stage and bool(t.get("meeting_on")) == (stage == "First meet")


def test_a_number_that_does_not_work_never_comes_back():
    db = desk()
    mail(db, checked="this")
    db.tables["settings"].append({"key": "dead_numbers", "value": '{"400111222": "2026-12-30"}'})
    assert _track(db, {"tom_next": "Reply to Jo at 0400 111 222: ask about the gym"})["where_now"].endswith("Tom next: Reply to Jo: ask about the gym.")


def test_margaret_s_note_on_the_deal_card_never_says_saved_too_early():
    db = desk()
    row = mail(db, checked="this")
    out = secretary.plan(db, row, db.tables["tracking"][0], {}, "", lambda *a, **k: {"note": "IM in.", "deal_note": "IM in from Jo, saved to folder"})
    assert out["deal_note"] == "IM in from Jo, saving to folder"


def test_the_sorter_sees_both_names_and_who_lists_it():
    deal = {"name": "Sunny Mechanical", "listing": "Great business, $10k a week", "suburb": "Perth", "seller": "Jo Lane"}
    assert sorter.described(deal) == 'Sunny Mechanical (advertised as "Great business, $10k a week") (Perth, listed by Jo Lane)'
    assert sorter.described({"name": "", "listing": "Gym", "suburb": ""}) == "Gym (WA)"
