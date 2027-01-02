"""What's Tom's stays Tom's (2 Jan 2027: "if it has been done by Tom or added, the agent should leave him alone").

  a task he added for himself   payload.own: no agent reads it, does it, closes it or asks him the same thing next to it
  a task he has done            no agent asks for it again in other words, until the broker writes or a few days pass
  a deal he's on                no follow-up goes out in his name while he has a task of his own there, or just did one

A task he gives to the agents has no mark, and the task router takes it as before. The website sets the mark
(web/lib/actions.ts). No AI here: rules every agent shares. Tom and Chen count the same.
"""
from datetime import datetime, timedelta

PEOPLE = ("Tom", "Chen")
NOTE = " (Tom's own task: he does it himself)"  # in a deal's story, for the agents that read it
QUIET = timedelta(days=4)  # the same as CHASE_DAYS in web/lib/next-move.ts, which then asks him about the deal


def own(task: dict) -> bool:
    """He added it for himself."""
    return (task.get("payload") or {}).get("own") is True


def decided(task: dict) -> bool:
    """He answered it himself, signed in on the desk. An agent that closes a task never answers it for him."""
    return task.get("decided_by") in PEOPLE


def his(task: dict) -> bool:
    """He added it, for himself or for the agents."""
    return own(task) or task.get("proposed_by") in PEOPLE


def just_did(db, business_id: str, now: datetime, within: timedelta = QUIET) -> str | None:
    """When he last finished or removed a task on this deal, if that was in the last few days."""
    done = db.rows("actions", business_id=f"eq.{business_id}", decided_by=f"in.({','.join(PEOPLE)})",
                   decided_at=f"gte.{(now - within).isoformat()}", select="decided_at")
    return max((str(a["decided_at"]) for a in done), default=None)


def leave_alone(db, business_id: str, now: datetime) -> bool:
    """He just did something here and nobody has written since, so there is nothing new to ask him."""
    did = just_did(db, business_id, now)
    return bool(did) and not any(m.get("checked") not in ("other", "none")
                                 for m in db.rows("mail", business_id=f"eq.{business_id}", incoming="eq.true", sent_at=f"gt.{did}", select="checked"))


def on_it(db, business_id: str, now: datetime, within: timedelta) -> bool:
    """He has the next step himself: a task of his own is open on the deal, or he just did one."""
    return any(own(a) for a in db.rows("actions", business_id=f"eq.{business_id}", status="eq.open", select="payload")) \
        or bool(just_did(db, business_id, now, within))
