"""What Tom said happened ("What happened?" on the website, web/lib/happened.ts), and what a bare tick doesn't say.

31 Dec 2026: Tom left a broker a message and ticked the call. The tracker read the tick as success and wrote that a first
meeting was scheduled. A tick says a task is finished with, never how it went. No AI here: rules every agent shares.
"""
import json
import re

DEAD_NUMBERS = "dead_numbers"  # settings: phone numbers Tom found don't work, by their last nine digits
NUMBER = re.compile(r"\+?\(?\d[\d ()-]{6,16}\d")
TICKED = re.compile(r"^Done: (?:call|ring|phone|contact|follow up|chase|reach|speak|talk|book|schedule|arrange)\b", re.I)
TICK_ONLY = " (ticked only: he didn't say how it went, or whether anyone answered)"

BOOKED = re.compile(r"\b(?:scheduled|booked|arranged|organi[sz]ed|confirmed|set up|locked in)\b.{0,40}\b(?:meet|meeting|visit)\b"
                    r"|\b(?:meet|meeting|visit)\b.{0,30}\b(?:is|was|been|now)\s+(?:\w+\s+)?(?:scheduled|booked|arranged|organi[sz]ed|confirmed|set|locked in)\b", re.I)
NOT_YET = re.compile(r"\b(?:not|no|never|yet|once|until|if|when|to be|needs?|wants?|asked|trying|waiting|before|after)\b|n't\b", re.I)


def digits(number: str | None) -> str:
    return re.sub(r"\D", "", number or "")[-9:]


# He said it before the list existed: "Not needed: Call Sam at 0400 111 222. Why: The phone number is not working".
SAID_DEAD = re.compile(r"\b(?:number|phone|mobile)\b[^.]{0,30}(?:\b(?:not work|wrong|disconnected|dead)|n't work)|\b(?:wrong|dead|disconnected) (?:phone )?number\b", re.I)
LIST_BEGAN = "2027-01-02T00:00:00+00:00"


def dead_numbers(db) -> set[str]:
    row = (db.rows("settings", key=f"eq.{DEAD_NUMBERS}") or [{}])[0]
    try:
        kept = json.loads(row.get("value") or "{}")
    except ValueError:
        kept = {}
    out = set(kept) if isinstance(kept, dict) else set()
    for a in db.rows("activity", text="like.Not needed: *", at=f"lt.{LIST_BEGAN}", order="at.desc", limit="300"):
        task, _, why = (a.get("text") or "").partition(" Why: ")
        if a.get("who") in ("Tom", "Chen") and SAID_DEAD.search(why) and (m := NUMBER.search(task)):
            out.add(digits(m.group(0)))
    return out


def dead_in(text: str | None, dead: set[str]) -> str | None:
    """The first number in the text that Tom found doesn't work."""
    return next((m.group(0).strip() for m in NUMBER.finditer(text or "") if digits(m.group(0)) in dead), None) if dead else None


def said_booked(text: str) -> bool:
    """The words claim a meeting is booked (not that one is wanted, asked for, or not booked yet)."""
    return any(BOOKED.search(s) and not NOT_YET.search(s) for s in re.split(r"(?<=[.!?;])\s+", text or ""))


def without_booked(text: str) -> str:
    """The same words with the sentences that claim a booked meeting taken out."""
    return " ".join(s for s in re.split(r"(?<=[.!?;])\s+", text or "") if not (BOOKED.search(s) and not NOT_YET.search(s))).strip()


def told(task: dict) -> dict | None:
    """What he said about this task, when he did."""
    t = (task.get("payload") or {}).get("told")
    return t if isinstance(t, dict) else None
