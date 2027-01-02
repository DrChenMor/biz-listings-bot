"""No reply: the agent sends the follow-ups itself, as new enquiries on the listing's site, so Tom doesn't have to.

Tom asked for this: an approach with no answer isn't a conversation yet, so following it up is the agent's job, the
same way it sent the first enquiry. It doesn't matter who approached: the agent's own enquiry, Tom's own web enquiry
or a follow-up Tom did by hand all count. Follow-ups go out on the desk's schedule (5, 12 and 20 days after the approach,
at least 4 days apart, the same as web/lib/steps.ts). The agent queues the enquiry again and the sender on the Mac sends
it, saying it's a follow-up. After the last one with no answer, the deal goes on Tom's To do list: call them, or pass.

Only listings on a site the agent can use. The rest (SEEK, say) stay on Tom's list as the desk's follow-up task.
Run with the reply reader. The log says only counts: the repository is public.
"""
from datetime import date, datetime, timedelta, timezone

from . import away, forms, toms

FOLLOW_UP_DAYS = (5, 12, 20)  # the same as FOLLOW_UP_DAYS in web/lib/steps.ts
MIN_GAP_DAYS = 4


def run(db, now: datetime | None = None) -> tuple[int, int]:
    """Returns (follow-ups queued, deals handed to Tom)."""
    now = now or datetime.now(timezone.utc)
    today = now.date()
    queued = handed = 0
    if away.holding(db, now):
        return 0, 0  # Tom is away: nothing new starts in his name until he's back (bizbot/broker/away.py)
    tracked = db.rows("tracking", stage="eq.Approached", archived_at="is.null")
    enquiries = {e["business_id"]: e for e in db.rows("enquiries")}

    for t in tracked:
        business_id = t["business_id"]
        enquiry = enquiries.get(business_id)
        # Queued or being sent: wait. Stopped or needing a person: that's with Tom already.
        if enquiry and enquiry["status"] != "Sent":
            continue
        business = (db.rows("businesses", id=f"eq.{business_id}") or [{}])[0]
        if not agent_can_send(business):
            continue
        approached = _day(t.get("approached_on")) or _day(enquiry and enquiry.get("sent_at"))
        if not approached:
            continue
        last_out = max(filter(None, [approached, _day(t.get("followed_up_on")), _day(enquiry and enquiry.get("sent_at"))]))
        if _answered(db, business_id, last_out.isoformat()):
            continue
        # Tom's own note in the last few days means he's on it.
        note = _day(t.get("status_note_at")) if t.get("status_note_by") != "Agent" else None
        if note and note >= approached and (today - note).days < FOLLOW_UP_DAYS[0]:
            continue
        # So does a task of his own here, or one he did in the last few days (toms.py).
        if toms.on_it(db, business_id, now, timedelta(days=FOLLOW_UP_DAYS[0])):
            continue
        sent = max((enquiry or {}).get("follow_ups") or 0, 1 if t.get("followed_up_on") else 0)
        if sent >= len(FOLLOW_UP_DAYS):
            if (today - last_out).days >= MIN_GAP_DAYS + 3 and _hand_to_tom(db, business_id, sent):
                handed += 1
            continue
        if (today - approached).days < FOLLOW_UP_DAYS[sent] or (today - last_out).days < MIN_GAP_DAYS:
            continue
        detail = f"No reply after {(today - approached).days} days: the agent sends follow-up {sent + 1} on the site."
        if enquiry:
            db.change("enquiries", enquiry["id"], status="Queued", follow_ups=sent + 1, detail=detail, updated_at=now.isoformat())
            enquiry_id = enquiry["id"]
        else:
            enquiry_id = db.add("enquiries", {"business_id": business_id, "status": "Queued", "asked_by": "Agent",
                                              "follow_ups": sent + 1, "detail": detail}).get("id")
        db.log(business_id, f"No reply in {(today - last_out).days} days, so it queued follow-up {sent + 1} on {business.get('site')}",
               agent="Follow-ups", story=f"enquiry:{enquiry_id}:{sent + 1}", title=f"Follow-up {sent + 1}", state="working")
        queued += 1
    return queued, handed


def agent_can_send(business: dict) -> bool:
    """A live sale listing on a site whose enquiry form the agent can fill."""
    return (business.get("site") in forms.SITES and bool(business.get("url")) and business.get("kind", "sale") == "sale"
            and business.get("status") not in ("Sold", "Removed"))


def _day(value) -> date | None:
    return date.fromisoformat(str(value)[:10]) if value else None


def _answered(db, business_id: str, since: str) -> bool:
    return bool(db.rows("mail", business_id=f"eq.{business_id}", incoming="eq.true", sent_at=f"gte.{since}", limit="1"))


def _hand_to_tom(db, business_id: str, sent: int) -> bool:
    key = "noreply:final"
    if db.rows("actions", business_id=f"eq.{business_id}", key=f"eq.{key}"):
        return False
    db.save("actions", {"business_id": business_id, "key": key, "kind": "ask", "proposed_by": "Agent",
                        "title": "No reply after all the follow-ups: call the broker, or pass?",
                        "detail": f"The first enquiry and {sent} follow-ups went out and nobody answered.",
                        "payload": {"kind": "no_reply"}}, "business_id,key")
    return True
