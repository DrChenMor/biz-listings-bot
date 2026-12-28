"""Maia's morning note for Tom: one message a day, not a stream. It starts with a kind line about his work (a short quote,
then something true he did), then what the agents did, what needs him, and what they learnt from his corrections. On
Mondays it adds the week's "Not right" list, for Chen and Tom to go through together.

Facts are counted from the database, no AI. Only the opening line uses the cheap model, and only with those counts: it
never praises what didn't happen. Kept in settings ("morning_note") for the dashboard. Made once a day, from 6am Perth;
not while Tom is away, and the first one back covers the whole time away.
"""
import json
import logging
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from .. import gemini
from ..budget import BudgetBlocked
from . import away

log = logging.getLogger(__name__)
KEY = "morning_note"
PERTH = ZoneInfo("Australia/Perth")

OPENING = """You are Maia, the manager of the agent team on Tom's deal desk. Tom buys small businesses in Western
Australia. Today's note opens with this quote: "{quote}" ({by}). Write the one warm, honest sentence that follows it,
about what Tom did{span}. Use only these facts, with their numbers exactly as given; leave out what's zero. If he did
little, be kind and look ahead, never invent. Speak to him as "you". Plain words, no long dashes, at most 30 words.
Facts: {facts}
Answer with JSON only: {{"line": "your sentence to Tom"}}"""

# Quotes we're sure are rightly credited (the model picks none itself: it misattributes). One a day, in turn.
QUOTES = [
    ("Price is what you pay. Value is what you get.", "Warren Buffett"),
    ("Well done is better than well said.", "Benjamin Franklin"),
    ("Diligence is the mother of good luck.", "Benjamin Franklin"),
    ("Chance favours only the prepared mind.", "Louis Pasteur"),
    ("Someone's sitting in the shade today because someone planted a tree a long time ago.", "Warren Buffett"),
    ("A journey of a thousand miles begins with a single step.", "Laozi"),
    ("Plans are worthless, but planning is everything.", "Dwight D. Eisenhower"),
    ("Genius is one percent inspiration and ninety-nine percent perspiration.", "Thomas Edison"),
    ("You miss 100% of the shots you don't take.", "Wayne Gretzky"),
    ("The best way to predict the future is to invent it.", "Alan Kay"),
    ("Fall seven times, stand up eight.", "Japanese proverb"),
    ("Be fearful when others are greedy, and greedy when others are fearful.", "Warren Buffett"),
    ("Nothing will come of nothing.", "William Shakespeare"),
    ("Rule No. 1: Never lose money. Rule No. 2: Never forget rule No. 1.", "Warren Buffett"),
]

# When the model can't be asked: still a kind start.
FALLBACK = {"quote": QUOTES[1][0], "by": QUOTES[1][1], "line": "Here's where the desk stands this morning."}


def _at(value) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")) if value else None
    except ValueError:
        return None


def load(db) -> dict:
    row = (db.rows("settings", key=f"eq.{KEY}") or [{}])[0]
    try:
        value = json.loads(row.get("value") or "{}")
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


def _names(db, ids) -> dict:
    ids = sorted({i for i in ids if i})
    if not ids:
        return {}
    shown = {t["business_id"]: t.get("display_name") for t in db.rows("tracking", business_id=f"in.({','.join(ids)})", select="business_id,display_name")}
    listed = {b["id"]: b.get("name") for b in db.rows("businesses", id=f"in.({','.join(ids)})", select="id,name")}
    return {i: (shown.get(i) or listed.get(i) or i)[:60] for i in ids}


def facts(db, since: datetime, now: datetime) -> dict:
    """What happened since, counted: Tom's work, the agents' work, what needs him, what the agents learnt."""
    def within(rows, field):
        return [r for r in rows if (t := _at(r.get(field))) and since <= t <= now]

    iso = since.isoformat()
    events = within(db.rows("todo_events", by="eq.Tom", at=f"gte.{iso}", select="event,business_id,at"), "at")
    moves = within(db.rows("activity", who="eq.Tom", at=f"gte.{iso}", select="business_id,text,at"), "at")
    moves = [m for m in moves if str(m.get("text") or "").startswith("Moved to ")]
    sent = within(db.rows("drafts", sent_at=f"gte.{iso}", select="business_id,sent_at"), "sent_at")
    mail = within(db.rows("mail", incoming="eq.true", sent_at=f"gte.{iso}", select="business_id,sent_at"), "sent_at")
    enquired = within(db.rows("enquiries", sent_at=f"gte.{iso}", select="business_id,sent_at"), "sent_at")
    read = within(db.rows("evaluations", at=f"gte.{iso}", select="business_id,at"), "at")
    wrong = within(db.rows("agent_lessons", answer="eq.no", at=f"gte.{iso}", select="id,at"), "at")
    rules = db.rows("agent_rules", status="eq.proposed", select="id")
    open_tasks = db.rows("actions", status="eq.open", select="business_id,payload")
    proposed = db.rows("drafts", status="eq.proposed", select="business_id")

    # A task planned for a later day isn't his yet; from its day on it is.
    today = now.astimezone(PERTH).date().isoformat()
    per_deal: dict[str, int] = {}
    for a in open_tasks:
        if a.get("business_id") and str((a.get("payload") or {}).get("due_on") or "") <= today:
            per_deal[a["business_id"]] = per_deal.get(a["business_id"], 0) + 1
    busiest = sorted(per_deal.items(), key=lambda kv: -kv[1])[:6]
    names = _names(db, [b for b, _ in busiest] + [m["business_id"] for m in moves])
    return {
        "tom": {"tasks": sum(1 for e in events if e.get("event") in ("done", "decided")), "emails": len(sent),
                "moved": [f"{names.get(m['business_id'], 'a deal')} to {str(m['text'])[9:].strip()}" for m in moves][:6]},
        "agents": {"replies": len(mail), "enquiries": len(enquired), "read": len(read)},
        "needs": {"tasks": sum(per_deal.values()), "emails": len(proposed),
                  "deals": [{"id": b, "name": names.get(b, b), "tasks": n} for b, n in busiest]},
        "learnt": {"not_right": len(wrong), "rules": len(rules)},
    }


def week_review(db, now: datetime) -> list[dict]:
    """The week's "Not right" reports, newest first, for Chen and Tom's weekly look: which agent, what, and why."""
    since = now - timedelta(days=7)
    rows = [r for r in db.rows("agent_lessons", answer="eq.no", at=f"gte.{since.isoformat()}", order="at.desc", limit="40")
            if (t := _at(r.get("at"))) and t >= since and not r.get("ignored")]
    names = _names(db, [r.get("business_id") for r in rows])
    return [{"id": r["id"], "agent": r.get("kind") or "all", "what": str(r.get("question") or "")[:200], "why": str(r.get("note") or "")[:200],
             "deal": names.get(r.get("business_id")) if r.get("business_id") else None, "business_id": r.get("business_id")} for r in rows[:25]]


def opening(db, ask, f: dict, span: str, day: int = 0) -> dict:
    quote, by = QUOTES[day % len(QUOTES)]
    moved: dict[str, int] = {}
    for m in f["tom"]["moved"]:
        stage = m.rsplit(" to ", 1)[-1]
        moved[stage] = moved.get(stage, 0) + 1
    said = {"tasks done": f["tom"]["tasks"], "emails sent": f["tom"]["emails"],
            **{f"deals moved to {stage}": n for stage, n in moved.items()}}
    try:
        answer = ask(db, "Maia", gemini.READ, OPENING.format(quote=quote, by=by, span=span, facts=json.dumps(said)), max_output=150)
        line = gemini.no_dashes(str(answer.get("line") or "")).strip()[:240]
    except BudgetBlocked:
        line = ""
    except Exception:  # noqa: BLE001  a kind fallback beats no note
        log.warning("Maia couldn't write the morning opening")
        line = ""
    return {"quote": quote, "by": by, "line": line or FALLBACK["line"]}


def run(db, ask=gemini.ask, now: datetime | None = None) -> str:
    """Makes today's note once, from 6am Perth. Returns what it did, for the run log."""
    now = now or datetime.now(timezone.utc)
    perth = now.astimezone(PERTH)
    today = perth.date().isoformat()
    note = load(db)
    if note.get("day") == today or perth.hour < 6:
        return "nothing new"
    held = away.holding(db, now)
    if held:
        return f"no morning note: {held}"
    back = away.last_back(db, now)
    since = _at(note.get("made_at")) or now - timedelta(days=1)
    returning = bool(back and back["from"] > (note.get("day") or ""))
    if returning:
        since = min(since, datetime.fromisoformat(back["from"]).replace(tzinfo=PERTH))
    since = max(since, now - timedelta(days=31))
    f = facts(db, since, now)
    span = " while he was away" if returning else " yesterday"
    weekly = perth.weekday() == 0 or (now - since) >= timedelta(days=6)
    db.save("settings", {"key": KEY, "value": json.dumps({
        "day": today, "made_at": now.isoformat(), "since": since.isoformat(), "back": returning,
        "opening": opening(db, ask, f, span, perth.timetuple().tm_yday), **f, "review": week_review(db, now) if weekly else None,
    })}, "key")
    return "wrote the morning note" + (" and the week's Not right list" if weekly else "")
