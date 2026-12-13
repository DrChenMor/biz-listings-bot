"""No reply after 5 days: the agent sends the enquiry again by itself, so Tom doesn't have to approve a follow-up.

Tom asked for this: an approach with no answer isn't a conversation yet, so following it up is the agent's job, the
same way it sent the first enquiry. It queues the enquiry again (the sender on the Mac sends it, saying it's a
follow-up). That covers the agent's own enquiries and Tom's own web enquiries on the sites the agent can use. After a
second try with no answer, the deal goes on Tom's To do list: call them, or pass.

Run with the reply reader on GitHub every 30 minutes. The log says only counts: the repository is public.
"""
from datetime import datetime, timedelta, timezone

from . import forms

WAIT_DAYS = 5
TRIES = 1  # follow-ups the agent sends before it hands the deal to Tom


def run(db, now: datetime | None = None) -> tuple[int, int]:
    """Returns (follow-ups queued, deals handed to Tom)."""
    now = now or datetime.now(timezone.utc)
    cutoff = (now - timedelta(days=WAIT_DAYS)).isoformat()
    queued = handed = 0
    tracked = {t["business_id"]: t for t in db.rows("tracking", stage="eq.Approached", archived_at="is.null")}
    enquiries = {e["business_id"]: e for e in db.rows("enquiries")}

    for business_id, enquiry in enquiries.items():
        if enquiry["status"] != "Sent" or not enquiry.get("sent_at") or enquiry["sent_at"] > cutoff:
            continue
        if business_id not in tracked or _answered(db, business_id, enquiry["sent_at"]):
            continue
        if enquiry.get("follow_ups", 0) < TRIES:
            db.change("enquiries", enquiry["id"], status="Queued", follow_ups=enquiry.get("follow_ups", 0) + 1,
                      detail=f"No reply in {WAIT_DAYS} days: the agent sends it again.", updated_at=now.isoformat())
            db.log(business_id, f"No reply in {WAIT_DAYS} days, so the agent queued the enquiry again")
            queued += 1
        elif _hand_to_tom(db, business_id, enquiry):
            handed += 1

    # Tom's own web enquiries (no agent enquiry yet) on a site the agent can use.
    for business_id, t in tracked.items():
        if business_id in enquiries:
            continue
        last = max(filter(None, [t.get("approached_on"), t.get("followed_up_on"), (t.get("status_note_at") or "")[:10]]), default=None)
        if not last or str(last) > cutoff[:10] or _answered(db, business_id, str(last)):
            continue
        business = (db.rows("businesses", id=f"eq.{business_id}") or [{}])[0]
        if business.get("site") not in forms.SITES or not business.get("url") or business.get("status") in ("Sold", "Removed"):
            continue
        db.add("enquiries", {"business_id": business_id, "status": "Queued", "asked_by": "Agent", "follow_ups": 1,
                             "detail": f"Tom's approach had no reply in {WAIT_DAYS} days: the agent sends the enquiry again."})
        db.log(business_id, f"No reply in {WAIT_DAYS} days to Tom's approach, so the agent queued a follow-up enquiry")
        queued += 1
    return queued, handed


def _answered(db, business_id: str, since: str) -> bool:
    return bool(db.rows("mail", business_id=f"eq.{business_id}", incoming="eq.true", sent_at=f"gte.{since}", limit="1"))


def _hand_to_tom(db, business_id: str, enquiry: dict) -> bool:
    key = f"noreply:{enquiry['id']}"
    if db.rows("actions", business_id=f"eq.{business_id}", key=f"eq.{key}"):
        return False
    db.save("actions", {"business_id": business_id, "key": key, "kind": "ask", "proposed_by": "Agent",
                        "title": "No reply after two enquiries: call the broker, or pass?",
                        "detail": "The agent sent the enquiry twice and heard nothing back.",
                        "payload": {"kind": "no_reply"}}, "business_id,key")
    return True
