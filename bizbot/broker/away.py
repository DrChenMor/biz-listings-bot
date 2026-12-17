"""Away: Tom and Chen say when they're away, and the agents hold the work that starts new things in Tom's name until
they're back. Everything else keeps going: emails are read and filed, deals tracked, drafts written for Tom's yes.

Held while Tom is away (the work that would land replies on a desk nobody is watching):
  Starter     no first enquiries on newly Interested businesses
  Follow-ups  no chasing; the chases due go on the first run after he's back
  Morning     no morning note; the first one back covers the whole time away

Chen away holds nothing on its own: the agents carry on, and Tom is there. But Chen's Mac is likely off, and two jobs live
on it: the Sender (site enquiries, every 30 minutes from 8am to 8pm) and the Mac-only site check (8pm). While it's off:
  - enquiries wait in the queue, and Maia's check-up doesn't call that a fault;
  - when it's back, each pulse sends the next two, oldest first, and a follow-up whose broker replied meanwhile is
    never sent (agent._answered_since);
  - the first pulse runs the missed site check (agent-send-pulse.command).
Everything else runs in the cloud (GitHub, Tom's Gmail copier script) and doesn't need the Mac.

The setting is "away" in settings, JSON:
[{"who": "Tom", "from": "2026-12-24", "until": "2027-01-02", "note": "..."}], days in Perth, both days included.
"""
import json
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

KEY = "away"
PERTH = ZoneInfo("Australia/Perth")


def spells(db) -> list[dict]:
    row = (db.rows("settings", key=f"eq.{KEY}") or [{}])[0]
    try:
        value = json.loads(row.get("value") or "[]")
    except ValueError:
        return []
    return [s for s in value if isinstance(s, dict) and s.get("who") and s.get("from") and s.get("until")] if isinstance(value, list) else []


def away_now(db, who: str = "Tom", now: datetime | None = None) -> dict | None:
    """Who's spell of being away covers today (Perth), or None."""
    today = (now or datetime.now(timezone.utc)).astimezone(PERTH).date().isoformat()
    return next((s for s in spells(db) if s["who"] == who and s["from"] <= today <= s["until"]), None)


def holding(db, now: datetime | None = None) -> str | None:
    """Why the agents hold new work right now ("Tom is away until 2 Jan"), or None when they don't."""
    spell = away_now(db, "Tom", now)
    if not spell:
        return None
    back = date.fromisoformat(spell["until"])
    return f"Tom is away until {back.day} {back.strftime('%b')}"


def last_back(db, now: datetime | None = None) -> dict | None:
    """Tom's spell away that ended most recently, before today: the morning note on his return covers it."""
    today = (now or datetime.now(timezone.utc)).astimezone(PERTH).date().isoformat()
    ended = [s for s in spells(db) if s["who"] == "Tom" and s["until"] < today]
    return max(ended, key=lambda s: s["until"]) if ended else None
