"""Away and back (17 Dec): while Tom is away nothing new starts in his name; the day he's back it all picks up, paced,
and nothing goes to a broker who answered meanwhile. Chen away (his Mac off) only makes the queue wait."""
import json
from datetime import datetime, timezone

from bizbot.broker import away, followups, morning, starter
from test_replies import FakeDb

AWAY = [{"who": "Tom", "from": "2026-12-20", "until": "2027-01-03"}, {"who": "Chen", "from": "2026-12-20", "until": "2027-01-03"}]
DURING = datetime(2026, 12, 28, 2, tzinfo=timezone.utc)  # 10am Perth, both away
BACK = datetime(2027, 1, 4, 2, tzinfo=timezone.utc)  # 10am Perth, the first day back


def desk():
    db = FakeDb()
    db.tables["settings"].append({"key": away.KEY, "value": json.dumps(AWAY)})
    for n in (1, 2):
        db.tables["tracking"].append({"business_id": f"bsale:{n}", "stage": "Approached", "archived_at": None, "approached_on": "2026-12-12"})
        db.tables["businesses"].append({"id": f"bsale:{n}", "site": "bsale", "url": f"https://bsale.example/{n}", "status": "Active", "kind": "sale"})
        db.add("enquiries", {"business_id": f"bsale:{n}", "status": "Sent", "sent_at": "2026-12-12T02:00:00Z", "follow_ups": 0})
    db.tables["reviews"].append({"business_id": "bsale:3", "mark": "Interested"})
    db.tables["businesses"].append({"id": "bsale:3", "name": "New gym", "site": "bsale", "url": "https://bsale.example/3", "status": "Active", "kind": "sale"})
    # Broker 2 answered while everyone was away.
    db.tables["mail"].append({"business_id": "bsale:2", "incoming": True, "sent_at": "2026-12-30T01:00:00Z"})
    return db


def test_nothing_new_starts_while_tom_is_away():
    db = desk()
    assert away.holding(db, DURING) == "Tom is away until 3 Jan"
    assert followups.run(db, DURING) == (0, 0) and starter.run(db, DURING) == (0, 0)
    assert all(e["status"] == "Sent" for e in db.tables["enquiries"])
    assert "no morning note" in morning.run(db, lambda *a, **k: {"line": "x"}, DURING)


def test_the_first_day_back_picks_it_all_up_and_skips_who_answered():
    db = desk()
    assert away.holding(db, BACK) is None
    assert followups.run(db, BACK) == (1, 0)  # broker 1 chased; broker 2 answered, so not
    chased = {e["business_id"]: e for e in db.tables["enquiries"]}
    assert chased["bsale:1"]["status"] == "Queued" and chased["bsale:1"]["follow_ups"] == 1
    assert chased["bsale:2"]["status"] == "Sent"
    queued, _ = starter.run(db, BACK)
    assert queued == 1  # the business Tom marked Interested before he left
    # One follow-up per broker per run: nothing more until the Sender has sent it, then at least 4 days apart.
    assert followups.run(db, BACK) == (0, 0)
    morning.run(db, lambda *a, **k: {"line": "Welcome back."}, BACK)
    note = morning.load(db)
    assert note["back"] is True and note["since"].startswith("2026-12-20")
