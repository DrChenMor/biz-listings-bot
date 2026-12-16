"""The after-meeting agent: asks for Tom's notes, writes the debrief once per new note, then hands to the analyst."""
from datetime import date

from bizbot.broker import debrief
from test_replies import FakeDb


def deal(stage="First meet", meeting_on=None):
    db = FakeDb()
    db.tables["tracking"].append({"business_id": "seek:1", "stage": stage, "display_name": "F45 Booragoon", "meeting_on": meeting_on})
    db.tables["businesses"].append({"id": "seek:1", "name": "F45 Training Studio", "suburb": "Booragoon"})
    return db


ANSWER = {"how_it_went": "Kez was open — keen to sell.", "learned": [{"fact": "Rent is $6,500 a month", "source": "meeting notes"}],
          "pros": ["Members stay"], "cons": [], "risks": ["Lease ends in 2027"], "still_missing": ["The lease"],
          "next_questions": ["Can the lease be extended?"], "deal_notes": "Worth a closer look.",
          "analysis": {"turnover_annual": {"value": "620000", "source": "meeting notes"}, "made_up_row": {"value": "1", "source": "x"}}}


def test_with_no_notes_it_asks_tom_once_after_the_meeting_day():
    db = deal(meeting_on="2026-12-12")
    debrief.run(db, ask=lambda *a, **k: AssertionError("no AI"), today=date(2026, 12, 14))
    debrief.run(db, ask=lambda *a, **k: AssertionError("no AI"), today=date(2026, 12, 14))
    asks = [a for a in db.tables["actions"] if a["key"].startswith("meeting_notes")]
    assert len(asks) == 1 and "F45 Booragoon" in asks[0]["title"]


def test_no_ask_before_the_meeting_or_without_a_date():
    # Tom's notes: it asked about a meeting booked for 16 Dec, and about one only asked for.
    for meeting_on in ("2026-12-16", "2026-12-14", None):
        db = deal(meeting_on=meeting_on)
        debrief.run(db, ask=lambda *a, **k: AssertionError("no AI"), today=date(2026, 12, 14))
        assert not db.tables["actions"], meeting_on


def test_an_early_ask_is_taken_back():
    db = deal(meeting_on="2026-12-16")
    db.tables["actions"].append({"id": 7, "business_id": "seek:1", "key": "meeting_notes", "status": "open", "title": "How did it go?"})
    debrief.run(db, ask=lambda *a, **k: AssertionError("no AI"), today=date(2026, 12, 14))
    assert db.tables["actions"][0]["status"] == "skipped" and "16" in db.tables["actions"][0]["payload"]["closed_why"]


def test_old_deals_past_first_meet_are_left_alone():
    db = deal(stage="Pitch / offer", meeting_on="2026-10-01")
    debrief.run(db, ask=lambda *a, **k: AssertionError("no AI"), today=date(2026, 12, 14))
    assert not db.tables["actions"]


def test_notes_make_one_debrief_and_the_analyst_follows(monkeypatch):
    db = deal(meeting_on="2026-12-12")
    db.tables["meeting_notes"].append({"id": 1, "business_id": "seek:1", "notes": "Met Kez. Rent 6.5k a month. Turnover about 620k.",
                                       "added_by": "Tom", "added_at": "2026-12-14", "met_on": "2026-12-12"})
    db.tables["actions"].append({"business_id": "seek:1", "key": "meeting_notes:2026-12-12", "status": "open"})
    handed, asked = [], []
    monkeypatch.setattr(debrief.analyst, "review", lambda db_, bid, summary, stamp, ask: handed.append(stamp))

    def ask(db_, helper, model, prompt, **kw):
        asked.append((helper, kw.get("thinking"), prompt))
        return ANSWER
    assert debrief.run(db, ask=ask, today=date(2026, 12, 14)) == 1
    assert debrief.run(db, ask=ask, today=date(2026, 12, 14)) == 0  # nothing new: no second AI call
    saved = db.tables["debriefs"][0]["summary"]
    assert len(asked) == 1 and asked[0][:2] == ("Meeting analyst", "medium") and "Rent 6.5k" in asked[0][2]
    assert saved["analysis"] == {"turnover_annual": {"value": "620000", "source": "meeting notes"}}
    assert "—" not in saved["how_it_went"]
    assert db.tables["actions"][0]["status"] == "done" and handed and handed[0][-1].startswith("debrief@")


def test_the_ask_comes_half_an_hour_after_the_meeting_not_the_next_day():
    # Tom's note, 16 Dec: KC Direct met at 13:00 and the ask was due the next day; and its early ask never came back.
    from datetime import datetime
    from bizbot.broker import meetings
    db = FakeDb()
    db.tables["tracking"] = [{"business_id": "kc", "stage": "First meet", "display_name": "KC Direct"}]
    meetings.add(db, "kc", [{"day": "2026-12-16", "time": "13:00", "kind": "first meet", "with": "the owner"}], date(2026, 12, 16))
    db.tables["actions"] = [{"id": 1, "business_id": "kc", "key": "meeting_notes:2026-12-16", "status": "skipped", "decided_by": "Agent",
                             "title": "How did the meeting with KC Direct go? Add your notes", "payload": {"closed_why": "The meeting is on 2026-12-16: I'll ask after it."}}]
    no_ai = lambda *a, **k: AssertionError("no AI")
    debrief.run(db, ask=no_ai, now=datetime(2026, 12, 16, 13, 20, tzinfo=meetings.PERTH))
    assert db.tables["actions"][0]["status"] == "skipped"
    debrief.run(db, ask=no_ai, now=datetime(2026, 12, 16, 13, 37, tzinfo=meetings.PERTH))
    assert db.tables["actions"][0]["status"] == "open" and len(db.tables["actions"]) == 1


def test_a_pitch_meeting_at_a_later_stage_is_asked_about_too():
    from datetime import datetime
    from bizbot.broker import meetings
    db = FakeDb()
    db.tables["tracking"] = [{"business_id": "pf", "stage": "Pitch / offer", "display_name": "Pilates Fit"}]
    meetings.add(db, "pf", [{"day": "2026-12-18", "time": "1:00", "kind": "pitch"}, {"day": "bad"}], date(2026, 12, 16))
    assert meetings.load(db)[0]["time"] == "01:00"
    meetings.add(db, "pf", [{"day": "2026-12-18", "time": "13:00", "kind": "pitch"}], date(2026, 12, 16))
    assert len(meetings.load(db)) == 1, "one meeting a day for a deal"
    db.tables["settings"][0]["value"] = '[{"business_id": "pf", "day": "2026-12-18", "time": "13:00", "kind": "pitch", "with": ""}]'
    debrief.run(db, ask=lambda *a, **k: AssertionError("no AI"), now=datetime(2026, 12, 18, 13, 45, tzinfo=meetings.PERTH))
    assert db.tables["actions"][0]["key"] == "meeting_notes:2026-12-18"
    assert db.tables["actions"][0]["title"].endswith("say how to proceed")


def test_a_meeting_still_to_come_is_offered_for_toms_calendar_once():
    from bizbot.broker import meetings
    db = FakeDb()
    db.tables["actions"] = []
    m = {"day": "2026-12-18", "time": "13:00", "kind": "pitch", "with": "Shalee"}
    assert meetings.propose_calendar(db, "pf", "Pilates Fit", m, date(2026, 12, 16))
    assert not meetings.propose_calendar(db, "pf", "Pilates Fit", m, date(2026, 12, 16)), "once"
    assert not meetings.propose_calendar(db, "pf", "Pilates Fit", {**m, "day": "2026-12-15"}, date(2026, 12, 16)), "not a past one"
    task = db.tables["actions"][0]
    assert task["title"] == "Add it to your calendar: Pitch meeting: Pilates Fit with Shalee, Fri 18 Dec at 13:00"
    assert task["payload"]["kind"] == "calendar_add" and task["payload"]["time"] == "13:00"
