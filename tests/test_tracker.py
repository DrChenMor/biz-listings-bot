"""The deal tracker and the analyst read the deal's story, so they work from where the deal really is."""
from bizbot.broker import analyst, story, tracker
from test_replies import FakeDb


def f45(stage="Documents in"):
    db = FakeDb()
    db.tables["businesses"].append({"id": "seek:1", "name": "F45 Training Booragoon"})
    db.tables["tracking"].append({"business_id": "seek:1", "stage": stage, "display_name": "F45 Training Studio"})
    db.tables["evaluations"].append({"business_id": "seek:1"})
    for i, (incoming, body) in enumerate([
        (False, "Sunday at 12pm would work great for me.\n\nCheers,\n*Tom Harari*\n*Entrepreneur*"),
        (True, "It was so great meeting you yesterday!\n\nOn Sun, 7 Dec 2026, Tom wrote:\n> Thanks for meeting"),
        (False, "Thanks so much, I'll go over everything and be in touch."),
    ]):
        db.tables["mail"].append({"gmail_id": f"m{i}", "business_id": "seek:1", "incoming": incoming, "sent_at": f"2026-12-0{5 + i}T10:00:00Z",
                                  "sender": "Kez <kez@f45.example>" if incoming else "Tom", "subject": "Re: F45 NDA", "body": body, "thread_id": "t1"})
    db.tables["mail"].reverse()  # newest first, as the database gives them
    db.tables["actions"].append({"id": 9, "business_id": "seek:1", "key": "decide:old", "status": "open", "proposed_by": "Agent",
                                 "title": "Do you want to meet the owner of F45?", "payload": {"kind": "decide"}})
    return db


def test_the_story_cuts_quotes_and_signatures():
    text, facts = story.tell(f45(), "seek:1")
    assert "I'll go over everything" in text and "Thanks for meeting" not in text and "Entrepreneur" not in text
    assert "id 9: Do you want to meet the owner of F45?" in text and len(facts["mail"]) == 3


def test_the_tracker_sees_tom_met_the_owner_and_closes_what_no_longer_fits():
    db = f45()
    db.tables["actions"].append({"id": 10, "business_id": "seek:1", "status": "open", "proposed_by": "Agent",
                                 "title": "Ask Kez for the P&L", "payload": {"kind": "next_step"}})
    prompts = []

    def ask(db_, helper, model, prompt, **kw):
        prompts.append(prompt)
        return {"where": "Tom met Kez on 7 Dec and is going over the numbers — then he decides.", "waiting_on": "tom",
                "tom_next": "decide: deal bundle or pass", "stage": "First meet", "met_owner": True,
                "stale": [{"id": 9, "why": "Tom already met the owner"}, {"id": 10, "why": "Tom has the P&L"}, {"id": 99, "why": "not a real task"}]}

    assert tracker.run(db, ask) == 1
    t = db.tables["tracking"][0]
    assert t["stage"] == "First meet" and t["waiting_on"] == "tom" and "—" not in t["where_now"] and "Tom next: decide" in t["where_now"]
    # Tom's decision stays his (T & Z, 16 Dec: closing it took his Pass button away); other old tasks close.
    decision, old = db.tables["actions"][0], db.tables["actions"][1]
    assert decision["status"] == "open"
    assert old["status"] == "skipped" and old["payload"]["closed_why"] == "Tom has the P&L"
    assert [e["detail"] for e in db.tables["todo_events"]] == [{"why": "Tom has the P&L", "by_agent": "Deal tracker"}]
    # Nothing changed since: it doesn't pay to look again.
    assert tracker.run(db, ask) == 0 and len(prompts) == 1


def test_the_tracker_never_moves_a_deal_back_and_clears_answered_emails():
    db = f45(stage="Deal analysis")
    db.tables["actions"].clear()
    tracker.run(db, lambda *a, **k: {"where": "Tom is deciding.", "waiting_on": "tom", "stage": "Documents in", "met_owner": True,
                                     "latest_needs_answer": False, "stale": []})
    assert db.tables["tracking"][0]["stage"] == "Deal analysis"
    closed = db.tables["actions"][0]
    assert closed["key"] == "reply:m1" and closed["status"] == "skipped"


def test_asking_for_a_meeting_is_not_first_meet_but_a_booked_one_is():
    # Tom's notes: Rockingham moved to First meet when only a meeting was asked for; KC Direct's 16 Dec meeting had no date.
    db = f45()
    db.tables["actions"].clear()
    tracker.run(db, lambda *a, **k: {"where": "Tom asked for a meeting.", "waiting_on": "broker", "stage": "First meet",
                                     "met_owner": False, "meeting_on": None, "stale": []})
    t = db.tables["tracking"][0]
    assert t["stage"] == "Documents in" and not t.get("meeting_on")
    db = f45()
    db.tables["actions"].clear()
    tracker.run(db, lambda *a, **k: {"where": "Meeting booked for 16 Dec.", "waiting_on": "nobody", "stage": "First meet",
                                     "met_owner": False, "meeting_on": "2026-12-16", "stale": []})
    t = db.tables["tracking"][0]
    assert t["stage"] == "First meet" and t["meeting_on"] == "2026-12-16"


def test_a_deal_with_only_tom_s_note_is_read_too():
    # KC Direct: no emails, just Tom's note "First meet scheduled for 16/12/2026".
    db = FakeDb()
    db.tables["businesses"].append({"id": "cre:1", "name": "Specialist Transport Business"})
    db.tables["tracking"].append({"business_id": "cre:1", "stage": "First meet", "status_note": "First meet scheduled for 16/12/2026"})
    prompts = []

    def ask(db_, helper, model, prompt, **kw):
        prompts.append(prompt)
        return {"where": "Meeting booked for 16 Dec.", "waiting_on": "nobody", "stage": "First meet", "meeting_on": "2026-12-16", "stale": []}
    assert tracker.run(db, ask) == 1
    assert "16/12/2026" in prompts[0] and db.tables["tracking"][0]["meeting_on"] == "2026-12-16"


def test_after_meeting_the_analyst_asks_bundle_or_pass():
    db = f45(stage="Deal analysis")
    seen = []

    def ask(db_, helper, model, prompt, **kw):
        seen.append(prompt)
        return {"recommend": "meet", "headline": "Cheap studio, growing.", "question": "You met Kez: build the deal bundle, or pass?"}
    out = analyst.review(db, "seek:1", {"verdict": "Worth a closer look", "headline": "h"}, ["x"], ask)
    assert "HAS already met the owner" in seen[0] and "I'll go over everything" in seen[0]
    assert out["recommend"] == "more_info" and out["after_meeting"]  # "meet" isn't a choice any more
    task = [a for a in db.tables["actions"] if a["key"].startswith("decide:") and a["key"] != "decide:old"][0]
    assert task["payload"]["after_meeting"] and task["title"].startswith("You met Kez")


def test_no_task_while_tom_waits_on_their_answer():
    db = f45(stage="Documents in")
    db.tables["actions"].clear()
    out = analyst.review(db, "seek:1", {"verdict": "Worth a closer look", "headline": "h"}, ["y"],
                         lambda *a, **k: {"recommend": "waiting", "headline": "Tom asked to meet; waiting on Kez."})
    assert out["recommend"] == "waiting" and db.tables["actions"] == []


def test_an_email_filed_under_several_deals_is_marked_in_the_story():
    db = f45()
    db.tables["mail"].append({**db.tables["mail"][0], "business_id": "seek:2"})  # the newest email, also under another deal
    text, _ = story.tell(db, "seek:1")
    assert text.count("also filed under 1 other deal") == 1


def test_the_tracker_writes_the_note_but_never_over_toms_newer_one():
    answer = {"where": "Tom asked for a meeting.", "waiting_on": "broker", "stage": "Documents in", "met_owner": False,
              "note": "Asked for a meeting, not booked yet", "stale": []}
    db = f45()
    db.tables["tracking"][0].update(status_note="Spoke to BR - waiting for docs", status_note_by="Tom", status_note_at="2026-12-01T00:00:00Z")
    tracker.run(db, lambda *a, **k: answer)
    t = db.tables["tracking"][0]
    assert (t["status_note"], t["status_note_by"]) == ("Asked for a meeting, not booked yet", "Agent")
    # Tom wrote his note after the latest email: his words stay.
    db = f45()
    db.tables["tracking"][0].update(status_note="Meeting Friday, my call", status_note_by="Tom", status_note_at="2026-12-09T00:00:00Z")
    tracker.run(db, lambda *a, **k: answer)
    assert db.tables["tracking"][0]["status_note"] == "Meeting Friday, my call"


def test_a_new_step_keeps_toms_line_under_it_and_notes_never_go_back():
    # Tom's note, 16 Dec: Como's "spoke to BR" was lost, and "Follow-up 2 sent" turned back into "Enquiry sent".
    from bizbot.broker import story
    t = {"status_note": "spoke to BR", "status_note_by": "Tom", "status_note_at": "2026-12-14T02:00:00+00:00"}
    assert story.compose("Follow-up 2 sent on the site, 16 Dec", t, "2026-12-16T03:00:00+00:00") == \
        "Follow-up 2 sent on the site, 16 Dec · Tom, 14 Dec: spoke to BR"
    later = {"status_note": "Follow-up 2 sent on the site, 16 Dec · Tom, 14 Dec: spoke to BR", "status_note_by": "Agent",
             "status_note_at": "2026-12-16T03:00:00+00:00"}
    assert story.compose("Broker replied, IM attached", later, "2026-12-17T03:00:00+00:00") == \
        "Broker replied, IM attached · Tom, 14 Dec: spoke to BR"
    assert story.compose("Meeting booked", later, "2026-12-23T03:00:00+00:00") == "Meeting booked", "a week on, it's only in the History"
    db = FakeDb()
    db.tables["tracking"] = [{"business_id": "b", **later}]
    assert not story.set_note(db, "b", db.tables["tracking"][0], "Enquiry sent, waiting for broker", "2026-12-15T00:00:00+00:00", "Tracker", "2026-12-16T05:00:00+00:00")
    assert story.set_note(db, "b", db.tables["tracking"][0], "Broker sent the IM", "2026-12-17T00:00:00+00:00", "Tracker", "2026-12-17T01:00:00+00:00")
    assert db.tables["tracking"][0]["status_note"] == "Broker sent the IM · Tom, 14 Dec: spoke to BR"


def test_documents_in_needs_documents_and_a_signed_nda_is_nda_signed():
    # Tom, 17 Dec: Perth CBD Printing went to Documents in when he only asked for the IM; National Edtech stayed at
    # Approached after he signed the NDA.
    from bizbot.broker import tracker
    db = FakeDb()
    db.tables.setdefault("evaluations", [])
    db.tables["actions"] = [{"business_id": "p", "status": "done", "payload": {"kind": "nda"}}]
    facts = {"mail": [{"incoming": True, "attachments": [{"name": "image001.png"}, {"name": "Printing NDA.pdf"}]}]}
    assert tracker.nda_done(db, "p") and not tracker.nda_done(db, "q")
    assert not tracker.documents_here(db, "p", facts), "a signature picture and the NDA are not documents"
    facts["mail"].append({"incoming": True, "attachments": [{"name": "Information Memorandum.pdf"}]})
    assert tracker.documents_here(db, "p", facts)
    db.tables["evaluations"].append({"business_id": "q"})
    assert tracker.documents_here(db, "q", {"mail": []}), "the reader read the folder"
