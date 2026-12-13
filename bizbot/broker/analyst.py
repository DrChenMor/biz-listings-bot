"""The deal analyst: one small job. After the document reader has read a deal's files, the analyst writes Tom a short
preliminary review (what's good, what worries it, what's missing, what to ask the owner) and recommends a next step:
meet the owner, ask the broker for more first, or pass. Tom gets one task: read the review and decide. His decisions are
kept (agent_lessons, kind "continue") and read before the next review, so the analyst learns what Tom goes for.

It reads the reader's findings, not the files again, so a review costs a fraction of a cent.
"""
import hashlib

from .. import gemini

RECOMMEND = ("meet", "more_info", "pass")

PROMPT = """You are the deal analyst on Tom's team. Tom buys small businesses in Western Australia to own and grow. The
document reader has already read the broker's files; its findings are below (figures carry their source). Write Tom a
short, honest preliminary review so he can decide whether to meet the owner. Use only the findings: never invent a
figure. Plain words, short points, no long dashes, no filler.
Learn from Tom's past decisions below: lean the way he went.
Answer with JSON only:
{"recommend": "meet" | "more_info" (ask the broker for what's missing before meeting) | "pass",
 "headline": one sentence: what the business is and why you recommend this,
 "good": [up to 3 points], "worries": [up to 3 points], "missing": [up to 4 things to get from the broker],
 "meeting_questions": [up to 4 questions for the owner],
 "question": one short question to Tom naming the business, like "Do you want to meet the owner of Talkabout Tours?"}"""


def lessons(db, limit: int = 15) -> str:
    lines = []
    for r in db.rows("agent_lessons", kind="eq.continue", order="at.desc", limit=str(limit)):
        chose = {"yes": "met the owner", "more": "asked for more first", "no": "passed"}.get(r["answer"], r["answer"])
        lines.append(f'- {r.get("question") or "A deal"}: Tom {chose}' + (f' ({r["note"][:200]})' if r.get("note") else ""))
    return "\n".join(lines) or "None yet."


def review(db, business_id: str, summary: dict, stamp: list[str], ask=gemini.ask) -> dict:
    """Write the review, keep it with the evaluation, and give Tom his one task. Returns the review."""
    business = (db.rows("businesses", id=f"eq.{business_id}") or [{}])[0]
    tracking = (db.rows("tracking", business_id=f"eq.{business_id}") or [{}])[0]
    name = tracking.get("display_name") or (summary.get("facts") or {}).get("real_name", {}).get("value") or business.get("name") or "this business"
    findings = {k: summary.get(k) for k in ("verdict", "headline", "asking_price", "years", "adjusted_profit", "price_to_profit",
                                            "lease", "staff", "owner_involvement", "strengths", "risks", "missing")}
    answer = ask(db, "Deal analyst", gemini.WRITE,
                 f"{PROMPT}\n\nTom's past decisions:\n{lessons(db)}\n\nThe business: {name}, {business.get('suburb') or 'WA'}, "
                 f"asking {business.get('price_text') or 'not given'}.\n\nThe reader's findings:\n{findings}",
                 max_output=1500, thinking="low", business_id=business_id)
    out = {
        "recommend": answer.get("recommend") if answer.get("recommend") in RECOMMEND else "more_info",
        "headline": gemini.no_dashes(str(answer.get("headline") or summary.get("headline") or ""))[:400],
        **{k: [gemini.no_dashes(str(x))[:300] for x in (answer.get(k) or [])][:4] for k in ("good", "worries", "missing", "meeting_questions")},
    }
    question = gemini.no_dashes(str(answer.get("question") or f"Do you want to meet the owner of {name}?"))[:200]
    db.patch("evaluations", {"business_id": f"eq.{business_id}"}, {"analysis": out})
    if tracking.get("stage") == "Passed" or tracking.get("archived_at"):
        db.log(business_id, f"The analyst reviewed the documents ({RECOMMEND_WORDS[out['recommend']]}); the deal is already passed, so no task.")
        return out
    last = (db.rows("mail", business_id=f"eq.{business_id}", incoming="eq.true", order="sent_at.desc", limit="1") or [{}])[0]
    key = hashlib.sha1("|".join(stamp).encode()).hexdigest()[:10]
    db.save("actions", {"business_id": business_id, "key": f"decide:{key}", "kind": "ask", "proposed_by": "Agent",
                        "title": question, "detail": out["headline"],
                        "payload": {"kind": "decide", "recommend": out["recommend"], "verdict": summary.get("verdict"),
                                    "missing": out["missing"], "gmail_id": last.get("gmail_id"), "thread_id": last.get("thread_id")}},
            "business_id,key")
    db.log(business_id, f"The analyst reviewed the documents and recommends: {RECOMMEND_WORDS[out['recommend']]}.")
    return out


RECOMMEND_WORDS = {"meet": "meet the owner", "more_info": "ask the broker for more first", "pass": "pass"}
