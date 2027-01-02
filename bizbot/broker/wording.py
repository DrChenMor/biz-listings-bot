"""Maia notices when Tom keeps taking the same words out of emails, and asks him about the emails that still have them.

The reply writer reads Tom's changes, but the fixed emails (templates) don't: the "NDA form done" one goes to brokers by
itself and still asked for the financials he had deleted three times (Chen, 2 Jan 2027: "maybe that is something the agent
or maia should ask tom"). By rule, not AI, so it costs nothing and can't make a question up. Nothing changes until he says
yes in the pop-up on the Dashboard (web/components/maia-question.tsx), and the same words are asked about once, ever.

It only looks at the last thing a sentence asks for ("the IM AND THE FINANCIALS?"): taking that out always leaves a
sentence that reads well.
"""
from __future__ import annotations

import json
import re
from datetime import datetime

from . import brain

KEY = "wording:"  # settings: one row a question, so an answer on the website never meets a write from here
TIMES = 3  # from this many different businesses' emails
FIXED = ("nda_done", "nda_signed")  # never his own choice of words when they go as they are
SMALL = {"a", "an", "and", "the", "of", "for", "to", "in", "on", "at", "with", "your", "you", "me", "my", "any", "also", "please", "as", "well", "be", "is"}
_LAST = re.compile(r"^(?P<head>.+?)(?P<cut>,?\s+(?:and|as well as|along with|plus)\s+(?P<piece>[^,]+?))\s*[.?!]*$", re.I | re.S)


def words(text: str) -> frozenset[str]:
    return frozenset(w for w in re.findall(r"[a-z']+", text.lower()) if w not in SMALL)


def same(a: frozenset[str], b: frozenset[str]) -> bool:
    """"the last few years of financials" and "the financials for the last few years" ask for one thing."""
    return bool(a and b) and len(a & b) / len(a | b) >= 0.75


def last_things(text: str) -> list[tuple[str, str, str]]:
    """(the rest of the sentence, the words to cut, the thing itself) for each sentence that ends in "and something"."""
    found = []
    for sentence in re.findall(r"[^.?!\n]+[.?!]*", text):
        m = _LAST.match(sentence)
        # A list of three ("A, B and C") would read badly without its "and C"; names and blanks are never the point.
        if m and "," not in m["head"] and len(words(m["piece"])) >= 2 and not re.search(r"[\[\]{}\d]", m["cut"]):
            found.append((m["head"], m["cut"], m["piece"].strip()))
    return found


def taken_out(before: str, after: str) -> list[str]:
    """What Tom cut from the end of a sentence he otherwise kept."""
    left = words(after)
    return [piece for head, _, piece in last_things(before)
            if not words(piece) & left and len(words(head) & left) >= 0.75 * len(words(head))]


def notice(db, now: datetime) -> int:
    """Puts at most one new question to Tom a run. Returns how many."""
    asked = {r["key"]: json.loads(r["value"]) for r in db.rows("settings", key=f"like.{KEY}*")}
    texts = _templates(db)
    for key, q in asked.items():  # he changed the template himself meanwhile: nothing left to ask
        if q.get("status") == "open" and not any(e["cut"] in texts.get(e["key"], "") for e in q["emails"]):
            db.save("settings", {"key": key, "value": json.dumps({**q, "status": "settled"})}, "key")
    if any(q.get("status") == "open" and any(e["cut"] in texts.get(e["key"], "") for e in q["emails"]) for q in asked.values()):
        return 0  # one question at a time

    groups: list[dict] = []
    for r in brain.usable(db.rows("agent_lessons", kind="eq.reply", answer="eq.changed", order="at.desc", limit="200")):
        if r.get("decided_by") != "Tom" or not (r.get("before") and r.get("after") and r.get("business_id")):
            continue
        for piece in taken_out(r["before"], r["after"]):
            group = next((g for g in groups if same(g["words"], words(piece))), None)
            if not group:
                groups.append(group := {"words": words(piece), "deals": set()})
            group["deals"].add(r["business_id"])
    for g in groups:
        if len(g["deals"]) < TIMES or any(same(g["words"], words(q.get("words") or "")) for q in asked.values()):
            continue
        still = [(key, cut, piece) for key, body in texts.items() for _, cut, piece in last_things(body) if same(g["words"], words(piece))]
        if not still or _kept(db, g["words"]) >= len(g["deals"]):
            continue
        db.save("settings", {"key": KEY + "-".join(sorted(g["words"]))[:100], "value": json.dumps(
            {"status": "open", "at": now.isoformat(), "words": still[0][2], "times": len(g["deals"]),
             "emails": [{"key": key, "cut": cut} for key, cut, _ in still]})}, "key")
        return 1
    return 0


def _templates(db) -> dict[str, str]:
    from .replies import DEFAULTS
    saved = {r["key"]: r["body"] for r in db.rows("templates")}
    return {key: saved.get(key) or t["body"] for key, t in DEFAULTS.items()}


def _kept(db, thing: frozenset[str]) -> int:
    """The emails he sent with those words left in."""
    sent = db.rows("drafts", status="eq.sent", outcome="eq.as_is", order="id.desc", limit="200", select="template,business_id,body")
    return len({d["business_id"] for d in sent if d.get("template") not in FIXED
                and any(same(thing, words(piece)) for _, _, piece in last_things(d.get("body") or ""))})
