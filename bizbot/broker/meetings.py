"""Meetings on the desk, at any stage: a first meet with the owner, a pitch, a call or a visit, each with its day and,
when the emails or Tom's notes give it, its time. The deal tracker writes them (it reads the emails and notes); the
after-meeting agent asks Tom how one went half an hour after it ends; the website's Coming up shows each once.

Kept as JSON in settings ("meetings"), so no new table is needed: a few dozen rows at most."""
import json
import re
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

KEY = "meetings"
PERTH = ZoneInfo("Australia/Perth")
KINDS = ("first meet", "pitch", "call", "visit", "meeting")
ASK_AFTER = timedelta(minutes=30)  # Tom: "like half an hour, an hour at most" after the meeting (cloud runs every 30)
NO_TIME = time(17, 0)  # no time known: ask at the end of the working day, not the next morning
KEEP_DAYS = 45


def load(db) -> list[dict]:
    row = (db.rows("settings", key=f"eq.{KEY}") or [{}])[0]
    try:
        found = json.loads(row.get("value") or "[]")
    except ValueError:
        return []
    return [m for m in found if isinstance(m, dict) and m.get("business_id") and m.get("day")] if isinstance(found, list) else []


def by_deal(db) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for m in load(db):
        out.setdefault(m["business_id"], []).append(m)
    return out


def clean(item: dict) -> dict | None:
    """One meeting from the tracker's answer, or None when its day isn't a real date."""
    try:
        day = date.fromisoformat(str(item.get("day") or "")[:10])
    except ValueError:
        return None
    hm = re.fullmatch(r"(\d{1,2}):(\d{2})", str(item.get("time") or "").strip())
    at = f"{int(hm.group(1)):02d}:{hm.group(2)}" if hm and int(hm.group(1)) < 24 and int(hm.group(2)) < 60 else None
    kind = str(item.get("kind") or "meeting").lower()
    return {"day": day.isoformat(), "time": at, "kind": kind if kind in KINDS else "meeting",
            "with": re.sub(r"\s+", " ", str(item.get("with") or ""))[:60]}


def add(db, business_id: str, items: list, today: date) -> list[dict]:
    """Adds the deal's meetings (one per day: a time found later fills in the one saved without). Returns the new ones."""
    saved = load(db)
    added = []
    for raw in items or []:
        m = clean(raw) if isinstance(raw, dict) else None
        if not m:
            continue
        same = next((s for s in saved if s["business_id"] == business_id and s["day"] == m["day"]), None)
        if same:
            if m["time"] and not same.get("time"):
                same["time"] = m["time"]
                added.append(same)
            continue
        saved.append({"business_id": business_id, **m})
        added.append(saved[-1])
    if added:
        keep = (today - timedelta(days=KEEP_DAYS)).isoformat()
        db.save("settings", {"key": KEY, "value": json.dumps(sorted([s for s in saved if s["day"] >= keep],
                                                                    key=lambda s: (s["day"], s.get("time") or "")))}, "key")
    return added


def ends(m: dict) -> datetime:
    """When to count the meeting as over: half an hour after its start (an hour-long meeting is asked about an hour on
    at most, since the cloud looks every 30 minutes)."""
    hm = (m.get("time") or "").split(":")
    start = time(int(hm[0]), int(hm[1])) if len(hm) == 2 else NO_TIME
    return datetime.combine(date.fromisoformat(m["day"]), start, PERTH) + ASK_AFTER


def label(m: dict) -> str:
    d = date.fromisoformat(m["day"])
    return f"{d:%a} {d.day} {d:%b}" + (f" at {m['time']}" if m.get("time") else "")
