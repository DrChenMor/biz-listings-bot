"""The sent check reads a site's copy of each enquiry and catches one that went out about another listing."""
from bizbot.broker import sentcheck
from test_replies import FakeDb

COPY = ('<p>Bsale ID <b>644750</b></p><p>Headline: Wholesale - Retail of High End Quality Gifts</p><p>Message:</p>'
        '<p>I&#39;m interested in your listing &quot;Profitable Baby Products Brand Stocked by Major National Retailers&quot; (Ref: 37372)</p>')


def test_a_message_about_another_listing_is_caught_once():
    db = FakeDb()
    db.tables["businesses"] = [{"id": "bsale:644750", "name": "Wholesale - Retail of High End Quality Gifts for all Special"},
                               {"id": "bsale:692423", "name": "37372 Profitable Baby Products Brand Stocked by Major Nation"}]
    db.tables["mail"] += [
        {"gmail_id": "g1", "business_id": "bsale:644750", "incoming": False, "saved_at": "2026-12-15T02:30:00Z",
         "subject": "[Bsale ID: 644750] Enquiry sent via Bsale", "body": COPY.replace("&quot;", '"')},
        {"gmail_id": "g2", "business_id": "bsale:692423", "incoming": False, "saved_at": "2026-12-15T02:20:00Z",
         "subject": "[Bsale ID: 692423] Enquiry sent via Bsale", "body": COPY.replace("&quot;", '"').replace("644750", "692423")},
    ]
    assert sentcheck.run(db) == 2
    tasks = db.tables["actions"]
    assert len(tasks) == 1 and tasks[0]["business_id"] == "bsale:644750" and "Baby Products" in tasks[0]["title"]
    assert db.tables["settings"][0]["value"] == "2026-12-15T02:30:00Z"
    assert sentcheck.run(db) == 0 and len(db.tables["actions"]) == 1


def test_a_copy_that_doesnt_quote_the_listing_is_left_alone():
    assert sentcheck.check("Thanks, the seller will be in touch.", "Gym")["result"] == "unknown"
    assert sentcheck.check('interested in your listing "36491 Well-established Gym - Strong"', "Well-Established Gym - Strong Membership")["result"] == "ok"
