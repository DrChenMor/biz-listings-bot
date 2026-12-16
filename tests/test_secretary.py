"""Margaret, the inbox secretary, decides each new email like Tom's secretary, tells him in his voice, and learns from his answers."""
from datetime import datetime, timezone

from bizbot.broker import secretary
from test_replies import desk

NOW = datetime(2026, 12, 16, 2, 0, tzinfo=timezone.utc)


def email(db, gid="m1", checked="this", sender="Jo Broker <jo@brokers.example>", saved="2026-12-16T01:00:00Z", **over):
    db.tables["mail"].append({"gmail_id": gid, "business_id": "bsale:1", "incoming": True, "sent_at": saved, "saved_at": saved,
                              "sender": sender, "subject": "Re: Your enquiry", "body": "Hi Tom, the IM is attached.",
                              "attachments": ["IM.pdf"], "thread_id": "t1", "checked": checked, "plan": None, **over})
    return db.tables["mail"][-1]


def says(**answer):
    calls = []

    def ask(db_, helper, model, prompt, **kw):
        calls.append((helper, prompt))
        return {"about": "the IM", "files": "information memorandum", "needs_tom": False, "why": "documents",
                "note": "Jo sent the IM. It's in the folder and the reader is on it.", **answer}
    return ask, calls


def test_documents_are_covered_by_the_agents_and_tom_gets_a_note_not_a_task():
    db = desk("Approached")
    m = email(db)
    ask, calls = says()
    assert secretary.run(db, ask, NOW) == 1
    assert m["plan"]["needs_tom"] is False and db.tables["actions"] == []
    step = db.tables["activity"][-1]
    assert step["agent"] == "Margaret" and step["story"] == "mail:m1" and step["state"] == "done"
    assert "Jo sent the IM" in step["text"]
    assert secretary.run(db, ask, NOW) == 0 and len(calls) == 1  # each email planned once


def test_a_question_only_tom_can_answer_gets_one_task_and_stays_with_him():
    db = desk("Approached")
    m = email(db, body="Before I send anything, what's your budget and how will you fund it?", attachments=[])
    ask, _ = says(needs_tom=True, why="asks his budget", note="Jo wants your budget and funding before sending the IM.")
    secretary.run(db, ask, NOW)
    task = db.tables["actions"][0]
    assert m["plan"]["needs_tom"] and task["key"] == "inbox:m1" and task["title"].startswith("Jo wants your budget")
    assert db.tables["activity"][-1]["state"] == "waiting"
    secretary.plan(db, m, db.tables["tracking"][0], {}, "", ask)  # planned again by hand: still one task
    assert len(db.tables["actions"]) == 1


def test_no_second_task_when_a_reply_already_waits_for_tom():
    db = desk("Approached")
    email(db)
    db.tables["drafts"].append({"business_id": "bsale:1", "status": "proposed", "question": "Can I tell Jo you're keen to meet?"})
    secretary.run(db, says(needs_tom=True)[0], NOW)
    assert db.tables["actions"] == []


def test_it_waits_for_the_mail_sorter_and_skips_what_isnt_for_this_deal():
    db = desk("Approached")
    unsorted = email(db, "m1", checked=None)
    other = email(db, "m2", checked="other")
    robot = email(db, "m3", sender="SEEK <noreply@seek.com.au>")
    old = email(db, "m4", saved="2026-12-01T01:00:00Z")
    ask, calls = says()
    assert secretary.run(db, ask, NOW) == 0 and calls == []
    assert unsorted["plan"] is None and old["plan"] is None
    assert other["plan"] == {"skip": True} and robot["plan"] == {"skip": True}


def test_an_archived_deal_is_skipped():
    db = desk("Approached")
    db.tables["tracking"][0]["archived_at"] = "2026-12-15T00:00:00Z"
    m = email(db)
    ask, calls = says()
    secretary.run(db, ask, NOW)
    assert m["plan"] == {"skip": True} and calls == []


def test_it_writes_in_tom_s_style_and_learns_from_his_rules_and_answers():
    db = desk("Approached")
    db.tables["agent_rules"] = [{"agent": "Margaret", "rule": "Always show me emails from Seale & Associates", "status": "active"}]
    db.tables["agent_lessons"] = [{"kind": "Margaret", "answer": "no", "question": "Moved Jo's price drop out of the inbox",
                                   "note": "price changes always need me", "at": "2026-12-15T00:00:00Z"}]
    email(db)
    ask, calls = says(note="Jo sent the IM — it's filed.")
    secretary.run(db, ask, NOW)
    prompt = calls[0][1]
    assert "Short and warm. Sign off Cheers," in prompt  # Tom's style guide
    assert "Always show me emails from Seale & Associates" in prompt
    assert "not right: Moved Jo's price drop out of the inbox (Tom: price changes always need me)" in prompt
    assert "—" not in db.tables["mail"][0]["plan"]["note"]  # never a long dash


def test_one_email_filed_under_two_deals_is_decided_once():
    db = desk("Approached")
    db.tables["tracking"].append({"business_id": "bsale:2", "stage": "Approached"})
    email(db)
    second = email(db)
    second["business_id"] = "bsale:2"
    ask, calls = says(needs_tom=True, note="Simon sent a calendar invite. Accept it.")
    secretary.run(db, ask, NOW)
    assert len(calls) == 1 and len(db.tables["actions"]) == 1 and second["plan"]["same_as"] == "bsale:1"


EOI = "https://docs.google.com/document/d/17LUXCNfuowQALcaZxLS8FdPHKpAqhkt47VX0kBo6rdM/edit?tab=t.0"


def test_a_linked_form_is_queued_for_the_folder_and_the_note_follows_the_email():
    db = desk("Deal bundle")
    db.tables["tracking"][0].update(status_note="Review everything", status_note_by="Tom", status_note_at="2026-12-12T08:00:00Z")
    email(db, body=f"Hi Tom, the next step is the Expression Of Interest form: {EOI}\nNegotiation tips: https://vimeo.com/1", attachments=[])
    db.tables["activity"].append({"business_id": "bsale:1", "who": "Tom", "at": "2026-12-16T01:30:00Z", "text": "Added EOI - Tom.docx to the Drive folder"})
    ask, calls = says(needs_tom=True, note="Paul sent the EOI form.", deal_note="EOI form in from Paul, Tom to fill it",
                      keep_links=[EOI, "https://made-up.example/x"])
    secretary.run(db, ask, NOW)
    assert [l["url"] for l in db.tables["link_saves"]] == [EOI]  # only links really in the email
    t = db.tables["tracking"][0]
    assert (t["status_note"], t["status_note_by"]) == ("EOI form in from Paul, Tom to fill it · Tom, 12 Dec: Review everything", "Agent")
    assert "Added EOI - Tom.docx" in calls[0][1]  # it sees what Tom already did


def test_toms_note_written_after_the_email_stays():
    db = desk("Deal bundle")
    db.tables["tracking"][0].update(status_note="Filled the EOI, sending Fri", status_note_by="Tom", status_note_at="2026-12-16T01:50:00Z")
    email(db, attachments=[])
    ask, _ = says(deal_note="EOI form in from Paul")
    secretary.run(db, ask, NOW)
    assert db.tables["tracking"][0]["status_note"] == "Filled the EOI, sending Fri"


def test_the_note_never_says_files_were_saved_before_they_are():
    from bizbot.broker.secretary import no_claims
    said = no_claims("Fral sent the Drive link and the booklet. Saved them to the deal folder for you to review.")
    assert "Saved them" not in said and said.endswith("Saving the files to the deal's Drive folder now.")
    assert no_claims("Fral sent the NDA link. Left it for you to sign.") == "Fral sent the NDA link. Left it for you to sign."
