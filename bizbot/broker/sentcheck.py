"""The sent check: one small job, no AI. Some sites email a copy of each enquiry the agent sent ("[Bsale ID: 644750]
Enquiry sent via Bsale"). It reads that copy and checks the message was about the listing it went to. On 15 Dec bsale
kept an earlier message in its form, and six brokers got a message about another business: if that ever happens again,
Tom hears about it the same hour, with the deal and what went wrong.
"""
import re

AGENT = "Sent check"
COPY = re.compile(r"enquiry sent via bsale|enquiring via bsale", re.I)
ASKED = re.compile(r"interested in your listing\s*[\"“]([^\"”]{8,200})[\"”]", re.I)


def run(db) -> int:
    """Checks the copies that came in since the last run. Returns how many it checked."""
    since = (db.rows("settings", key="eq.sent_check_at") or [{}])[0].get("value") or "2026-12-14T00:00:00Z"
    copies = [m for m in db.rows("mail", incoming="eq.false", saved_at=f"gt.{since}", subject="ilike.*via Bsale*",
                                 order="saved_at", limit="60") if COPY.search(m.get("subject") or "")]
    for mail in copies:
        business = (db.rows("businesses", id=f"eq.{mail['business_id']}", select="id,name") or [{}])[0]
        verdict = check(mail.get("body") or "", business.get("name") or "")
        if verdict["result"] == "wrong" and not db.rows("actions", key=f"eq.sentwrong:{mail['gmail_id']}", select="id"):
            db.log(mail["business_id"], f"The site's copy shows the enquiry asked about \"{verdict['about']}\", not this listing. "
                   "The broker got the wrong message", agent=AGENT, story=f"sent:{mail['gmail_id']}",
                   title="Enquiry sent with the wrong text", state="stuck")
            db.add("actions", {"business_id": mail["business_id"], "key": f"sentwrong:{mail['gmail_id']}", "kind": "ask",
                               "proposed_by": "Agent", "status": "open",
                               "title": f"The enquiry on {business.get('name') or 'this listing'} went out asking about "
                                        f"\"{verdict['about'][:60]}\". Send the broker a short correction?",
                               "detail": "The site's own copy of the enquiry shows another listing in the message. The sender "
                                         "now reads its form back before sending, but this one already went.",
                               "payload": {"kind": "sent_wrong", "gmail_id": mail["gmail_id"]}})
    if copies:
        db.save("settings", {"key": "sent_check_at", "value": max(m["saved_at"] for m in copies)}, "key")
    return len(copies)


def check(body: str, listing: str) -> dict:
    """"ok", "wrong" (the message names another listing) or "unknown" (the copy doesn't quote the listing)."""
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", body)).replace("&quot;", '"').replace("&amp;", "&")
    asked = ASKED.search(text)
    if not asked or not listing:
        return {"result": "unknown"}
    about = asked.group(1).strip()
    return {"result": "ok" if _same(about, listing) else "wrong", "about": about}


def _same(a: str, b: str) -> bool:
    """Listing titles, give or take a broker's number in front, capitals, dashes and a cut-off end."""
    def norm(s: str) -> str:
        return re.sub(r"[^a-z0-9]+", " ", re.sub(r"^\s*\d{4,6}\s+", "", s.lower())).strip()
    x, y = norm(a), norm(b)
    n = min(len(x), len(y), 30)
    return bool(n) and x[:n] == y[:n]
