"""The agents' brain, which Tom can see and correct on the Lessons page.

- Rules: short instructions in Tom's words (agent_rules), for every agent or one agent. Each agent reads the active rules
  that apply to it, and only those, so prompts stay short.
- Lessons: Tom's answers (agent_lessons). A lesson Tom marked "forget it" is skipped; one he corrected is read as his
  correction instead of the raw answer.
- The coach: once a week, when there are new lessons, it reads them with Tom's "not needed" notes and proposes up to
  three rules. Nothing changes until Tom makes a proposal a rule.
"""
import logging
from datetime import datetime, timedelta, timezone

from .. import gemini

log = logging.getLogger(__name__)

# The agents a rule can be for, by the names they use for the AI budget.
AGENTS = ("Mail sorter", "Reply reader", "Reply writer", "NDA check", "Document reader", "Deal analyst", "Deal tracker",
          "Meeting analyst", "Inbox agent", "Task router")


def rules(db, agent: str) -> str:
    """The active rules for this agent, as a block for its prompt ("" when there are none)."""
    found = [r["rule"] for r in db.rows("agent_rules", status="eq.active", order="made_at", limit="60")
             if r.get("agent") in ("all", agent)]
    if not found:
        return ""
    return "\n\nTom's rules (always follow these; they come before anything else here):\n" + "\n".join(f"- {r[:300]}" for r in found[:25])


def usable(lessons: list[dict]) -> list[dict]:
    """The lessons the agents still learn from: not the ones Tom said to forget."""
    return [r for r in lessons if not r.get("ignored")]


def corrected(r: dict) -> str:
    """Tom's correction of a lesson, as a line for a prompt, or "" when he didn't correct it."""
    return f' Tom corrected this: "{r["correction"][:300]}"' if r.get("correction") else ""


COACH = """You help Tom's team of small AI agents learn. Tom buys small businesses in Western Australia. Below are his
recent answers to the agents (yes, no, his changes to their drafts, his decisions on deals) and the tasks he marked
"not needed", with his reasons. Find patterns that repeat (at least twice) and write them as short rules an agent can
follow, in plain words and Tom's voice. Don't repeat a rule that already exists. No long dashes.
Answer with JSON only: {"rules": [{"agent": one of AGENTS or "all", "rule": one sentence, "why": a few words: which
answers show it}]}, at most three, or {"rules": []} when nothing repeats."""


def coach(db, ask=gemini.ask, now: datetime | None = None) -> int:
    """Propose rules from Tom's lessons, at most once a week and only when there are new ones. Returns how many."""
    now = now or datetime.now(timezone.utc)
    last = db.rows("agent_rules", made_by="eq.Coach", order="made_at.desc", limit="1")
    since = last[0]["made_at"] if last else "2000-01-01T00:00:00+00:00"
    if last and since > (now - timedelta(days=7)).isoformat():
        return 0
    fresh = usable(db.rows("agent_lessons", at=f"gt.{since}", order="at.desc", limit="60"))
    if len(fresh) < 5:
        return 0
    lines = []
    for r in fresh:
        if r["answer"] == "changed" and r.get("before") and r.get("after"):
            lines.append(f'- {r["kind"]}: changed "{r["before"][:250]}" to "{r["after"][:250]}"{corrected(r)}')
        else:
            lines.append(f'- {r["kind"]}: {r["answer"]} to "{(r.get("question") or "")[:150]}"'
                         + (f' ({r["note"][:150]})' if r.get("note") else "") + corrected(r))
    for r in db.rows("todo_events", event="eq.skipped", at=f"gt.{since}", order="at.desc", limit="20"):
        why = (r.get("detail") or {}).get("why")
        if r.get("by") != "Agent" and why:
            lines.append(f'- not needed: "{(r.get("title") or "")[:150]}" because {why[:150]}')
    have = [r["rule"] for r in db.rows("agent_rules", status="in.(active,proposed)", limit="60")]
    try:
        answer = _ask_coach(db, ask, have, lines)
    except Exception as e:  # the coach is a nice-to-have: it must never stop the agents' run
        log.info("The coach couldn't run: %s", type(e).__name__)
        return 0
    made = 0
    for r in (answer.get("rules") or [])[:3]:
        agent = r.get("agent") if r.get("agent") in AGENTS else "all"
        rule = gemini.no_dashes(str(r.get("rule") or "")).strip()[:300]
        if rule and rule not in have:
            db.add("agent_rules", {"agent": agent, "rule": rule, "status": "proposed", "why": gemini.no_dashes(str(r.get("why") or ""))[:200],
                                   "made_by": "Coach"})
            made += 1
    if not made:  # so it waits a week before reading the same lessons again
        db.add("agent_rules", {"agent": "all", "rule": "(nothing new to suggest)", "status": "declined", "made_by": "Coach"})
    return made


def _ask_coach(db, ask, have: list[str], lines: list[str]) -> dict:
    return ask(db, "Coach", gemini.WRITE,
                 f"{COACH.replace('AGENTS', ', '.join(AGENTS))}\n\nRules that exist:\n" + ("\n".join(f"- {r}" for r in have) or "none")
                 + "\n\nTom's answers:\n" + "\n".join(lines[:80]), max_output=800, thinking="low")
