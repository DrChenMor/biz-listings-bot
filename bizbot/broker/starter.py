"""The starter: one small job. When Tom marks a business Interested, it starts the engagement.

Tom's rule: Interested means "go". On a site whose enquiry form the agent can fill, the starter queues the first
enquiry and the sender on the Mac sends it (the deal moves to Approached once it's sent). On any other site, Tom gets
one task with the link, because the agent can't send there. It never touches a business anyone is already talking to:
a deal past Approached, one with an enquiry already, one with emails either way, one Tom approached himself (that's
the follow-up agent's), or the same business already on the desk under another site's listing. No AI here, so it costs nothing.

Run with the reply reader. The log says only counts: the repository is public.
"""
from datetime import datetime, timezone

from .followups import agent_can_send
from . import away

STARTABLE = ("Shortlist",)


def run(db, now: datetime | None = None) -> tuple[int, int]:
    """Returns (enquiries queued, tasks for Tom)."""
    now = now or datetime.now(timezone.utc)
    queued = asked = 0
    if away.holding(db, now):
        return 0, 0  # Tom is away: nothing new starts in his name until he's back (bizbot/broker/away.py)
    enquired = {e["business_id"] for e in db.rows("enquiries", select="business_id")}
    on_desk = None
    for review in db.rows("reviews", mark="eq.Interested"):
        business_id = review["business_id"]
        if business_id in enquired:
            continue
        business = (db.rows("businesses", id=f"eq.{business_id}") or [None])[0]
        if not business or business.get("same_as") or business.get("status") in ("Sold", "Removed") or business.get("kind", "sale") != "sale":
            continue  # a copy (its main listing carries the mark), or gone
        tracking = (db.rows("tracking", business_id=f"eq.{business_id}") or [None])[0]
        if tracking and (tracking.get("archived_at") or tracking.get("stage") not in STARTABLE):
            continue
        if db.rows("mail", business_id=f"eq.{business_id}", limit="1"):
            continue  # Tom is already in touch
        if on_desk is None:
            on_desk = _desk_titles(db)
        twin = _twin(business, on_desk)
        if twin:
            # The same business is on the desk under another site's listing: no second enquiry, but say so.
            if _explain_twin(db, business, twin):
                asked += 1
            continue
        if not tracking:
            db.save("tracking", {"business_id": business_id, "stage": "Shortlist", "owner": review.get("marked_by"),
                                 "updated_at": now.isoformat()}, "business_id")
        if agent_can_send(business):
            added = db.add("enquiries", {"business_id": business_id, "status": "Queued", "asked_by": "Agent",
                                         "detail": "Tom marked it Interested: the agent sends the first enquiry."})
            db.log(business_id, f"You marked it Interested, so it queued the first enquiry on {business.get('site')}",
                   agent="Starter", story=f"enquiry:{added.get('id')}:0", title="First enquiry", state="working")
            enquired.add(business_id)
            queued += 1
        elif _ask_tom(db, business):
            asked += 1
    return queued, asked


def _ask_tom(db, business: dict) -> bool:
    key = "start:enquire"
    if db.rows("actions", business_id=f"eq.{business['id']}", key=f"eq.{key}"):
        return False
    db.save("actions", {"business_id": business["id"], "key": key, "kind": "ask", "proposed_by": "Agent",
                        "title": f"Send the enquiry on {business.get('site')}: I can't fill that site's form"[:200],
                        "detail": f"You marked it Interested. Open the listing and enquire: {business.get('url') or ''}"[:500],
                        "payload": {"kind": "start_by_hand", "url": business.get("url")}}, "business_id,key")
    db.log(business["id"], f"You marked it Interested. The agent can't use {business.get('site')}'s form, so the enquiry is yours to send",
           agent="Starter", story=f"start:{business['id']}", title="First enquiry", state="waiting")
    return True


def _desk_titles(db) -> dict[str, str]:
    """Every listing on the desk (any stage, passed and archived too), by its plain title."""
    from ..db_sync import _plain_title

    titles = {}
    for t in db.rows("tracking", select="business_id"):
        b = (db.rows("businesses", id=f"eq.{t['business_id']}", select="name") or [{}])[0]
        if b.get("name"):
            titles[t["business_id"]] = _plain_title(b["name"])
    return titles


def _twin(business: dict, on_desk: dict[str, str]) -> str | None:
    """A listing on the desk with nearly the same title: the same business, maybe at another price on another site."""
    from rapidfuzz import fuzz

    from ..db_sync import _plain_title

    mine = _plain_title(business.get("name") or "")
    if len(mine.split()) < 3:
        return None
    return next((bid for bid, title in on_desk.items() if bid != business["id"] and fuzz.token_set_ratio(mine, title) >= 92), None)


def _explain_twin(db, business: dict, twin: str) -> bool:
    """Tom sees why nothing was sent. Still on the desk: a note on this listing. Archived or passed (Medicolegal: archived
    in November, listed again on SEEK at a new price): one question, approach it again? True when it asked."""
    t = (db.rows("tracking", business_id=f"eq.{twin}") or [{}])[0]
    other = (db.rows("businesses", id=f"eq.{twin}", select="name,site,price_text") or [{}])[0]
    where = f"{other.get('site')}, {t.get('stage')}"
    if t.get("archived_at") or t.get("stage") == "Passed":
        key = "start:again"
        if db.rows("actions", business_id=f"eq.{business['id']}", key=f"eq.{key}"):
            return False
        db.save("actions", {"business_id": business["id"], "key": key, "kind": "ask", "proposed_by": "Agent",
                            "title": f"Approach it again? You set it aside before ({where})"[:200],
                            "detail": (f"It's listed again on {business.get('site')} at {business.get('price_text') or 'a new price'}. "
                                       f"Before: {other.get('price_text') or 'no price'}. {business.get('url') or ''}")[:500],
                            "payload": {"kind": "start_again", "twin": twin, "url": business.get("url")}}, "business_id,key")
        db.log(business["id"], f"Tom marked it Interested. It's the business he set aside before ({where}), so the agent asked first")
        return True
    note = "Already on the desk"
    if not db.rows("activity", business_id=f"eq.{business['id']}", text=f"like.{note}*", limit="1"):
        db.log(business["id"], f"{note} as its {where} listing, so the agent sent nothing new here")
    return False
