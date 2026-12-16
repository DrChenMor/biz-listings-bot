"""The deal analyst: one small job. After the document reader has read a deal's files, the analyst writes Tom a short
preliminary review (what's good, what worries it, what's missing, what to ask the owner) and recommends a next step.
Before Tom has met the owner: meet them, ask for more first, or pass. After he has: build the deal bundle, ask for more
first, or pass. Tom gets one task: read the review and decide. His decisions are kept (agent_lessons, kind "continue")
and read before the next review, so the analyst learns what Tom goes for.

It reads the reader's findings and the deal's story (stage, emails, the tracker's note), not the files again, so a
review costs a fraction of a cent and never asks Tom to meet an owner he already met.
"""
import hashlib

from .. import gemini
from . import brain, story

RECOMMEND = ("meet", "bundle", "more_info", "pass", "waiting")

PROMPT = """You are the deal analyst on Tom's team. Tom buys small businesses in Western Australia to own and grow. The
document reader has already read the broker's files; its findings are below (figures carry their source). The deal's
story below says where things really stand: read it first. Write Tom a short, honest preliminary review so he can decide
the next step. Use only the findings and the story: never invent a figure. Plain words, short points, no long dashes, no
filler. Learn from Tom's past decisions below: lean the way he went.
{situation}
If the story shows Tom already asked for that next step (a meeting, more documents) and is waiting on their answer,
recommend "waiting": Tom then gets no task until they reply.
Answer with JSON only:
{{"recommend": {choices} | "waiting",
 "headline": one sentence: what the business is and why you recommend this,
 "good": [up to 3 points], "worries": [up to 3 points], "missing": [up to 4 things still to get],
 "meeting_questions": [up to 4 questions for the owner],
 "question": one short question to Tom naming the business, like {example}}}"""

BEFORE = ("Tom has NOT met the owner yet. The choices: meet the owner, ask for more first, or pass.",
          '"meet" | "more_info" (ask for what\'s missing before meeting) | "pass"',
          '"Do you want to meet the owner of Talkabout Tours?"')
AFTER = ("Tom HAS already met the owner. Don't suggest meeting them. The choices: build the deal bundle (the full analysis "
         "and offer pack), ask for more first, or pass.",
         '"bundle" | "more_info" (get what\'s missing before deciding) | "pass"',
         '"You met Kez at F45 Booragoon: build the deal bundle, or pass?"')

RECOMMEND_WORDS = {"meet": "meet the owner", "bundle": "build the deal bundle", "more_info": "ask for more first", "pass": "pass",
                   "waiting": "wait: Tom already asked them for the next step"}


def lessons(db, limit: int = 15) -> str:
    lines = []
    for r in brain.usable(db.rows("agent_lessons", kind="eq.continue", order="at.desc", limit=str(limit))):
        chose = {"yes": "went ahead", "more": "asked for more first", "no": "passed"}.get(r["answer"], r["answer"])
        lines.append(f'- {r.get("question") or "A deal"}: Tom {chose}' + (f' ({r["note"][:200]})' if r.get("note") else "") + brain.corrected(r))
    return "\n".join(lines) or "None yet."


def review(db, business_id: str, summary: dict, stamp: list[str], ask=gemini.ask) -> dict:
    """Write the review, keep it with the evaluation, and give Tom his one task. Returns the review."""
    business = (db.rows("businesses", id=f"eq.{business_id}") or [{}])[0]
    text, facts = story.tell(db, business_id)
    tracking = facts["tracking"]
    name = tracking.get("display_name") or (summary.get("facts") or {}).get("real_name", {}).get("value") or business.get("name") or "this business"
    met = story.stage_index(tracking.get("stage")) >= story.stage_index("First meet")
    situation, choices, example = AFTER if met else BEFORE
    findings = {k: summary.get(k) for k in ("verdict", "headline", "asking_price", "years", "adjusted_profit", "price_to_profit",
                                            "lease", "staff", "owner_involvement", "strengths", "risks", "missing")}
    where = f"\nThe tracker's note: {tracking['where_now']}" if tracking.get("where_now") else ""
    answer = ask(db, "Deal analyst", gemini.WRITE,
                 f"{PROMPT.format(situation=situation, choices=choices, example=example)}{brain.rules(db, 'Deal analyst')}\n\nTom's past decisions:\n{lessons(db)}"
                 f"\n\nThe deal's story:\n{text}{where}\n\nThe reader's findings:\n{findings}",
                 max_output=1500, thinking="low", business_id=business_id)
    allowed = ("bundle", "more_info", "pass", "waiting") if met else ("meet", "more_info", "pass", "waiting")
    out = {
        "recommend": answer.get("recommend") if answer.get("recommend") in allowed else "more_info",
        "after_meeting": met,
        "headline": gemini.no_dashes(str(answer.get("headline") or summary.get("headline") or ""))[:400],
        **{k: [gemini.no_dashes(str(x))[:300] for x in (answer.get(k) or [])][:4] for k in ("good", "worries", "missing", "meeting_questions")},
    }
    default = f"You met the owner of {name}: build the deal bundle, or pass?" if met else f"Do you want to meet the owner of {name}?"
    question = gemini.no_dashes(str(answer.get("question") or default))[:200]
    db.patch("evaluations", {"business_id": f"eq.{business_id}"}, {"analysis": out})
    # Passed, archived, or already past the analysis: nothing to ask.
    if out["recommend"] == "waiting":
        db.log(business_id, "The analyst reviewed the documents. Tom already asked them for the next step, so no task until they reply.")
        return out
    if tracking.get("stage") == "Passed" or tracking.get("archived_at") or story.stage_index(tracking.get("stage")) > story.stage_index("Deal analysis"):
        db.log(business_id, f"The analyst reviewed the documents ({RECOMMEND_WORDS[out['recommend']]}); the deal is past that step, so no task.")
        return out
    last = next((m for m in facts["mail"] if m.get("incoming")), {})
    key = hashlib.sha1("|".join(stamp).encode()).hexdigest()[:10]
    db.save("actions", {"business_id": business_id, "key": f"decide:{key}", "kind": "ask", "proposed_by": "Agent",
                        "title": question, "detail": out["headline"],
                        "payload": {"kind": "decide", "recommend": out["recommend"], "after_meeting": met, "verdict": summary.get("verdict"),
                                    "missing": out["missing"], "gmail_id": last.get("gmail_id"), "thread_id": last.get("thread_id")}},
            "business_id,key")
    db.log(business_id, f"Reviewed the documents and recommends: {RECOMMEND_WORDS[out['recommend']]}. Your call.", agent="Deal analyst",
           story=f"docs:{business_id}:review", title="Review of the documents", state="waiting")
    return out
