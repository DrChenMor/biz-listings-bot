"""Trying again, for work an AI or the network can break halfway. One set of rules for every agent that uses it:

  a bad answer     counts as a try; after MOST_TRIES the agent stops and the work goes to Tom
  Google or the database down   isn't the work's fault: it costs nothing and doesn't count, but ends after OUTAGE
  the AI budget    never counts: the work waits until there is money again

Emails that were read but not finished are kept in the desk's settings (KEY), as JSON: {"<gmail id>|<business id>":
{"since": when it began, "reading": what the reader found, "done": the steps that are finished, "tries": n}}.
An entry goes the moment its email is finished, so the list is nearly always empty. Only the reply job writes it, and
that job never overlaps with itself (agent-replies.yml). The step after Tom's tick is different: the NDA signer's job
runs it too (agent-sign.yml), so a task being written is marked busy, and the other job leaves it alone.
"""
import json
import re
from datetime import datetime, timedelta

import httpx

KEY = "reply_tries"
MOST_TRIES = 3
OUTAGE = timedelta(days=2)
BUSY = timedelta(hours=1)  # a job lasts 30 minutes at most: a mark older than this is from one that was cut off
FORGET = timedelta(days=30)  # an email that left the desk before it could be read
_DOWN = re.compile(r"HTTP (5\d\d|429)")


def load(db) -> dict[str, dict]:
    row = (db.rows("settings", key=f"eq.{KEY}") or [{}])[0]
    try:
        kept = json.loads(row.get("value") or "{}")
    except ValueError:
        return {}
    return {k: v for k, v in kept.items() if isinstance(v, dict)} if isinstance(kept, dict) else {}


def save(db, kept: dict[str, dict]) -> None:
    db.save("settings", {"key": KEY, "value": json.dumps(kept, ensure_ascii=False)}, "key")


def outage(error: Exception) -> bool:
    """A server that is down or slow, not a problem with this piece of work."""
    return isinstance(error, httpx.TransportError) or bool(_DOWN.search(str(error)))


def count(work: dict, error: Exception, now: datetime) -> bool:
    """Write one more failure on the work. True when the agent should stop trying."""
    began = datetime.fromisoformat(work.setdefault("failing_since", now.isoformat()))
    if not outage(error):
        work["tries"] = work.get("tries", 0) + 1
    return work.get("tries", 0) >= MOST_TRIES or now - began >= OUTAGE


def drafted(db, business_id: str, thread_id: str | None, since: str) -> bool:
    """A draft on this thread was made since then: a second try must never make another."""
    return any(d.get("thread_id") == thread_id for d in db.rows("drafts", business_id=f"eq.{business_id}", made_at=f"gte.{since}"))


def answered(db, business_id: str, thread_id: str | None, since: str) -> bool:
    """Tom wrote to the broker himself on this thread since then. An email of his about something else doesn't count."""
    return any(m.get("thread_id") == thread_id for m in db.rows("mail", business_id=f"eq.{business_id}", incoming="eq.false", sent_at=f"gte.{since}"))


def busy(work: dict, now: datetime) -> bool:
    """Another job is on it right now."""
    return bool(work.get("busy")) and now - datetime.fromisoformat(work["busy"]) < BUSY
