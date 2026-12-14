"""The mail sorter checks each email is about the deal it was filed under, cheaply."""
from bizbot.broker import sorter
from test_replies import FakeDb


def desk():
    db = FakeDb()
    db.tables["tracking"] += [{"business_id": "cre:2021381453", "stage": "NDA signed", "display_name": None},
                              {"business_id": "bsale:847", "stage": "Approached", "display_name": "Binder Engineering"}]
    db.tables["businesses"] += [{"id": "cre:2021381453", "name": "Long-Standing Business, Forward Work Secured", "suburb": "South West WA"},
                                {"id": "bsale:847", "name": "Engineering business 847", "suburb": "Perth"}]
    return db


def mail(db, subject, body="", gid="m1", business="cre:2021381453"):
    db.tables["mail"].append({"gmail_id": gid, "business_id": business, "incoming": True, "sent_at": "2026-12-09T01:00:00Z",
                              "sender": "Cameron <c@cre.example>", "subject": subject, "body": body, "attachments": [], "checked": None})
    return db.tables["mail"][-1]


def no_ai(*a, **k):
    raise AssertionError("no AI needed")


def test_an_email_naming_the_deal_needs_no_ai():
    db = desk()
    m = mail(db, "Re: Long-Standing Business, Forward Work Secured", "Here's the IM.")
    assert sorter.run(db, no_ai) == 1 and m["checked"] == "this"


def test_welcome_emails_are_about_no_business():
    db = desk()
    m = mail(db, "Welcome to https://www.business2sell.com.au")
    sorter.run(db, no_ai)
    assert m["checked"] == "none"


def test_an_email_about_another_deal_on_the_desk_moves_there():
    db = desk()
    m = mail(db, "Updated IM - 847", "Please find the updated IM attached.")
    prompts = []

    def ask(db_, helper, model, prompt, **kw):
        prompts.append(prompt)
        return {"about": "deal 1", "name": "Binder Engineering", "why": "listing 847"}
    sorter.run(db, ask)
    assert m["business_id"] == "bsale:847" and m["checked"] == "moved" and "deal 1: Binder Engineering" in prompts[0]


def test_another_business_off_the_desk_makes_nothing_and_unsure_asks_tom():
    db = desk()
    a = mail(db, "Jacked Supplements: any questions?", gid="m1")
    b = mail(db, "Following up", gid="m2")
    sorter.run(db, lambda d, h, m, prompt, **k: {"about": "other", "name": "Jacked Supplements"} if "Jacked" in prompt.rsplit("The email, from", 1)[1] else {"about": "unsure"})
    assert b["checked"] == "unsure" and a["checked"] == "other" and a["about"] == "Jacked Supplements"
    task = db.tables["actions"][0]
    assert task["key"] == "which:m2" and task["payload"]["kind"] == "which_deal"


def test_a_price_is_not_a_listing_number_and_the_brokers_archived_deal_is_offered():
    db = desk()
    db.tables["businesses"][-2]["name"] = "Long-Standing Business | $285K profit | $713,400"
    db.tables["tracking"].append({"business_id": "cre:2021274559", "stage": "Documents in", "display_name": None, "archived_at": "2026-12-02"})
    db.tables["businesses"].append({"id": "cre:2021274559", "name": "Established Asset-Backed Business", "suburb": ""})
    mail(db, "Re: Confidentiality Agreement", "Once you have reviewed the IM for 847...", gid="old", business="cre:2021274559")["checked"] = "this"
    m = mail(db, "Updated IM - 847", "I've updated the IM for 847, and the price is $285K... wait no: 400 units.")
    prompts = []

    def ask(db_, helper, model, prompt, **kw):
        prompts.append(prompt)
        n = next(line.split(":")[0].split()[1] for line in prompt.splitlines() if "[archived]" in line)
        return {"about": f"deal {n}", "name": "Established Asset-Backed Business"}
    sorter.run(db, ask)
    assert prompts and "Re: Confidentiality Agreement" in prompts[0]
    assert m["business_id"] == "cre:2021274559" and m["checked"] == "moved"
