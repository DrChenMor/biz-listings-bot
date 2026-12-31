"""The deal analyst: one small job. After the document reader has read a deal's files, the analyst writes Tom a short
preliminary review (what's good, what worries it, what's missing, what to ask the owner) and recommends a next step.
Before Tom has met the owner: meet them, ask for more first, or pass. After he has: build the deal bundle, ask for more
first, or pass. Tom gets one task: read the review and decide. His decisions are kept (agent_lessons, kind "continue")
and read before the next review, so the analyst learns what Tom goes for.

It reads the reader's findings and the deal's story (stage, emails, the tracker's note), not the files again, so a
review costs a fraction of a cent and never asks Tom to meet an owner he already met.

Some brokers (Bonza) want the buyer's questions before any meeting: NDA, then the business profile, then 3 to 7 questions
about that business, then a meeting if it fits. For their deals the analyst first writes those questions (from the
profile and Tom's Deal Review: what he needs to know before he meets an owner) as an email for Tom's yes. When the broker
answers, the reply reader hands the answers back here, and the analyst recommends: meet, ask more, or pass.
"""
import hashlib
import re
from datetime import datetime, timedelta, timezone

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

# Brokers who want specific questions before a meeting, matched on the deal's broker name or the sender of its emails.
# Only Bonza for now.
QUESTIONS_FIRST = ("bonza",)
QUESTIONS_TEMPLATE = "Questions"

# Tom's Deal Review (the desk's worksheet): what he needs to know before and at the first meeting.
DEAL_REVIEW = ("why the owner is selling and the time frame to sell; the owner's personal story and the business's story; "
               "years in business; whether the owner is the business (1), works in it (2) or just owns it (3); the team and "
               "who runs it day to day; whether it is a going concern; what's great and what's challenging; average monthly "
               "turnover and expenses; the industry and timing; any leverage points (lease, stock, equipment, debts)")

QUESTIONS_PROMPT = """You are the deal analyst on Tom's team. Tom buys small businesses in Western Australia to own and grow.
This deal's broker wants the buyer to send specific questions about the business before any meeting. Tom has the
business profile: the document reader's findings are below. Write 3 to 7 questions that only this business could be
asked, so the broker sees Tom did his homework: each one starts from something specific in the profile (a figure, the
lease, the staff, a product, a year) and asks what it leaves out or unclear, or what worries you in it. Never ask what
the profile already answers, and no generic questions.
Use Tom's Deal Review as the guide to what matters to him before he meets an owner: {review}.
Then write the email to the broker in Tom's style (style guide below): short, warm, thanks for the profile, the questions
as a numbered list, a line that he'd like to meet the owner if it fits. The body only, from the greeting to the sign-off
line, no signature. Plain words, no long dashes, no filler, never mention a price or an offer, never say AI wrote it.
Answer with JSON only: {{"questions": [the questions], "email": the email body}}"""

ANSWERS = ("\nThe broker has now answered Tom's questions (the last emails in the story). Judge the answers: recommend "
           '"meet" if it still fits, "more_info" if something important is still unclear (put it in "missing"), or "pass".')

RECOMMEND_WORDS = {"meet": "meet the owner", "bundle": "build the deal bundle", "more_info": "ask for more first", "pass": "pass",
                   "waiting": "wait: Tom already asked them for the next step"}


def lessons(db, limit: int = 15) -> str:
    lines = []
    for r in brain.usable(db.rows("agent_lessons", kind="eq.continue", order="at.desc", limit=str(limit))):
        chose = {"yes": "went ahead", "more": "asked for more first", "no": "passed"}.get(r["answer"], r["answer"])
        lines.append(f'- {r.get("question") or "A deal"}: Tom {chose}' + (f' ({r["note"][:200]})' if r.get("note") else "") + brain.corrected(r))
    return "\n".join(lines) or "None yet."


def questions_first(db, business: dict, mail: list[dict]) -> str | None:
    """The broker's name when they want the buyer's questions before a meeting (Bonza), else None."""
    seen = " ".join([business.get("seller") or ""] + [m.get("sender") or "" for m in mail if m.get("incoming")]).lower()
    return next((n.title() for n in QUESTIONS_FIRST if n in seen), None)


# Tom can ask for the questions himself, and then the email isn't one of the analyst's (Rockingham, 29 Dec).
HIS_QUESTIONS = re.compile(r"\bsend\b(?:(?!answer|repl).)*\byour questions\b|\bthese \d+ questions\b", re.I)


def question_emails(db, business_id: str) -> list[dict]:
    """Every email with the questions, whoever wrote it."""
    return [d for d in db.rows("drafts", business_id=f"eq.{business_id}")
            if d.get("template") == QUESTIONS_TEMPLATE or HIS_QUESTIONS.search(d.get("question") or "")]


def questions_state(db, business_id: str) -> str:
    """Where the questions step stands: "none" (not written yet), "proposed" (waiting for Tom's yes), "sent" (waiting for
    the broker), or "answered" (the broker wrote after the questions went)."""
    rows = [d for d in question_emails(db, business_id)
            if d.get("status") not in ("cancelled", "not_sent", "failed")]
    if not rows:
        return "none"
    sent = [d for d in rows if d.get("status") == "sent"]
    if not sent:
        return "proposed"
    went = max(d.get("sent_at") or d.get("created_at") or "" for d in sent)
    later = db.rows("mail", business_id=f"eq.{business_id}", incoming="eq.true", sent_at=f"gt.{went}", limit="1") if went else []
    return "answered" if later else "sent"


def is_answer(db, business_id: str, mail: dict) -> bool:
    """True when this email came from the broker after Tom's questions went: the answers."""
    sent = [d.get("sent_at") or d.get("created_at") or "" for d in question_emails(db, business_id) if d.get("status") == "sent"]
    return bool(sent) and bool(mail.get("incoming", True)) and (mail.get("sent_at") or "") > max(sent)


def catch_up(db, ask=gemini.ask, now: datetime | None = None, limit: int = 5) -> int:
    """Every Bonza deal with its documents read gets the questions step, not only the one read last (Tom, 31 Dec): send
    these questions, or pass? Once a deal: an email Tom took back, or questions he wrote himself, count as asked."""
    now = now or datetime.now(timezone.utc)
    made = tried = 0
    for t in db.rows("tracking", archived_at="is.null", stage='in.("NDA signed","Documents in")'):
        if tried >= limit:
            break
        business_id = t["business_id"]
        read = (db.rows("evaluations", business_id=f"eq.{business_id}") or [{}])[0]
        if not read.get("summary") or question_emails(db, business_id):
            continue
        business = (db.rows("businesses", id=f"eq.{business_id}") or [{}])[0]
        mail = [m for m in db.rows("mail", business_id=f"eq.{business_id}", order="sent_at.desc", limit="30") if m.get("checked") not in ("other", "none")]
        if not questions_first(db, business, mail):
            continue
        if any(not m.get("incoming") and str(m.get("sent_at") or "") > str(read.get("at") or "") and story.clean(m.get("body") or "", 3000).count("?") >= 3 for m in mail):
            continue
        # One that can't be written (no broker's address yet) is tried again tomorrow, not every half hour.
        trying = f"docs:{business_id}:questions"
        if db.rows("activity", business_id=f"eq.{business_id}", story=f"eq.{trying}", at=f"gte.{(now - timedelta(days=1)).isoformat()}", limit="1"):
            continue
        tried += 1
        name = t.get("display_name") or business.get("name") or "this business"
        if ask_questions(db, business_id, read["summary"], name, ask):
            made += 1
        else:
            db.log(business_id, "This broker wants questions before a meeting. I couldn't write them yet: there's no broker's email here, or too little in the documents.",
                   agent="Deal analyst", story=trying, title="Questions for the broker")
    return made


def ask_questions(db, business_id: str, summary: dict, name: str, ask=gemini.ask) -> bool:
    """The questions email to the broker, proposed for Tom's yes. True when it proposed one."""
    settings = {r["key"]: r["value"] for r in db.rows("settings", key="in.(agent_style,agent_signature)")}
    mail = (db.rows("mail", business_id=f"eq.{business_id}", incoming="eq.true", order="sent_at.desc", limit="1") or [None])[0]
    to = (re.findall(r"[\w.+'-]+@[\w-]+(?:\.[\w-]+)+", (mail or {}).get("sender") or "") or [""])[0].lower()
    if not mail or not to:
        return False
    findings = {k: summary.get(k) for k in ("verdict", "headline", "asking_price", "years", "adjusted_profit", "lease", "staff",
                                            "owner_involvement", "strengths", "risks", "missing")}
    answer = ask(db, "Deal analyst", gemini.WRITE,
                 f"{QUESTIONS_PROMPT.format(review=DEAL_REVIEW)}{brain.rules(db, 'Deal analyst')}\n\nTom's style guide:\n"
                 f"{settings.get('agent_style') or 'Short, friendly, plain Australian English. Signs off Cheers.'}"
                 f"\n\nThe business: {name}\nThe broker's last email (from {mail.get('sender')}, subject {mail.get('subject')}):\n"
                 f"{(mail.get('body') or '')[:1200]}\n\nThe reader's findings from the profile:\n{findings}",
                 max_output=900, thinking="low", business_id=business_id)
    questions = [gemini.no_dashes(str(q)).strip() for q in (answer.get("questions") or []) if str(q).strip()][:7]
    body = gemini.no_dashes(str(answer.get("email") or "")).strip()
    if len(questions) < 3 or not body:
        return False
    if settings.get("agent_signature"):
        body = f"{body}\n\n{settings['agent_signature']}"
    subject = mail.get("subject") or name
    business = (db.rows("businesses", id=f"eq.{business_id}") or [{}])[0]
    question = gemini.no_dashes(f"Send {questions_first(db, business, [mail]) or 'the broker'} these {len(questions)} questions about {name}, or pass?")[:200]
    db.add("drafts", {"business_id": business_id, "template": QUESTIONS_TEMPLATE, "recipients": [to],
                      "subject": subject if subject.lower().startswith("re:") else f"Re: {subject}",
                      "body": body, "thread_id": mail.get("thread_id"), "made_by": "Agent", "status": "proposed", "question": question})
    db.log(business_id, f"This broker wants questions before a meeting, so I wrote {len(questions)} about {name} from the profile. "
                        f"Asks you: {question}", agent="Deal analyst", story=f"docs:{business_id}:review", title="Questions for the broker",
           state="waiting")
    return True


def review(db, business_id: str, summary: dict, stamp: list[str], ask=gemini.ask) -> dict:
    """Write the review, keep it with the evaluation, and give Tom his one task. Returns the review."""
    business = (db.rows("businesses", id=f"eq.{business_id}") or [{}])[0]
    text, facts = story.tell(db, business_id)
    tracking = facts["tracking"]
    name = tracking.get("display_name") or (summary.get("facts") or {}).get("real_name", {}).get("value") or business.get("name") or "this business"
    met = story.stage_index(tracking.get("stage")) >= story.stage_index("First meet")
    asking = None if met or tracking.get("stage") == "Passed" or tracking.get("archived_at") or not questions_first(db, business, facts["mail"]) \
        else questions_state(db, business_id)
    if asking == "none" and ask_questions(db, business_id, summary, name, ask):
        return {"recommend": "questions", "after_meeting": False}
    if asking in ("proposed", "sent"):
        db.log(business_id, "Read the profile again. The questions to the broker are " + ("waiting for your yes" if asking == "proposed"
               else "with the broker") + ", so no task until they answer.", agent="Deal analyst")
        return {"recommend": "waiting", "after_meeting": False}
    situation, choices, example = AFTER if met else BEFORE
    if asking == "answered":
        situation += ANSWERS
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
