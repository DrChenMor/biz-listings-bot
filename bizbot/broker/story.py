"""A deal's story so far, short enough to send to a model: the stage, Tom's notes, the latest emails both ways (quoted
copies and signatures cut off), and the tasks open now. The deal tracker and the analyst both read it, so neither
works from documents alone and misses that Tom already met the owner."""
import re

from . import claims, happened, toms

STAGES = ["Shortlist", "Approached", "NDA signed", "Documents in", "First meet", "Deal analysis", "Deal bundle",
          "Pitch / offer", "Term sheet", "Due diligence", "Deal re-work", "Deal closed", "Completion"]

QUOTE = re.compile(r"\n\s*(On .{5,200}wrote:|From: |-----Original Message|_{8,}|>)", re.S)
AUTOMATIC_SUBJECT = re.compile(r"(copy of enquiry|accepted:|declined:|invitation:|automatic reply|out of office|welcome to|"
                               r"your enquiry has been (sent|received)|thank you for your enquiry)", re.I)
AUTOMATIC_SENDER = re.compile(r"(no-?reply|do-?not-?reply|notifications?)@", re.I)
SIGNATURE = re.compile(r"\n\s*\*?Tom Harari\*?.*", re.S)


def clean(body: str, limit: int = 700) -> str:
    """The new words of an email: what came before the quoted copy and Tom's signature, on one line."""
    text = (body or "").replace("\r", "")
    text = QUOTE.split("\n" + text, maxsplit=1)[0]
    text = SIGNATURE.sub("", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit] + ("..." if len(text) > limit else "")


def stage_index(stage: str | None) -> int:
    return STAGES.index(stage) if stage in STAGES else -1


def tell(db, business_id: str, emails: int = 14) -> tuple[str, dict]:
    """The story as text, and the facts it was built from (for the stamp and for acting on the answer)."""
    tracking = (db.rows("tracking", business_id=f"eq.{business_id}") or [{}])[0]
    business = (db.rows("businesses", id=f"eq.{business_id}") or [{}])[0]
    # Automatic notices ("Thank you for your enquiry", a site's copy of the enquiry) are kept, marked as notices: they
    # say the broker got the enquiry or the meeting request, which belongs in the deal's note.
    mail = [m for m in db.rows("mail", business_id=f"eq.{business_id}", order="sent_at.desc", limit=str(emails + 6))
            if m.get("checked") != "other" and (m.get("checked") != "none" or AUTOMATIC_SUBJECT.match((m.get("subject") or "").strip())
                                                or AUTOMATIC_SENDER.search(m.get("sender") or ""))][:emails]
    tasks = [a for a in db.rows("actions", business_id=f"eq.{business_id}", status="eq.open")]
    # One broker email can be filed under several of the broker's deals (Simon's calendar invite went under three).
    ids = ",".join(f'"{m["gmail_id"]}"' for m in mail if m.get("gmail_id"))
    filed = {}
    for row in (db.rows("mail", gmail_id=f"in.({ids})", select="gmail_id,business_id") if ids else []):
        filed[row["gmail_id"]] = filed.get(row["gmail_id"], 0) + 1
    people = [a for a in db.rows("activity", business_id=f"eq.{business_id}", order="at.desc", limit="30")
              if a.get("who") not in ("Email copier", "Agent")][:8]
    name = tracking.get("display_name") or business.get("name") or business_id
    lines = [f"Business: {name} ({business.get('suburb') or 'WA'}, asking {business.get('price_text') or 'not given'})",
             f"Stage on the desk: {tracking.get('stage') or 'none'}"]
    if tracking.get("status_note"):
        lines.append(f"Status note on the deal (by {tracking.get('status_note_by') or 'Tom'}, {str(tracking.get('status_note_at') or '')[:10]}): {tracking['status_note']}")
    if tracking.get("meeting_on"):
        lines.append(f"Meeting date on the desk: {tracking['meeting_on']}")
    # The people, so a task can name who to call or write to, with the number (Tom, 17 Dec: "Contact broker BR").
    people_here = db.rows("contacts", business_id=f"eq.{business_id}", select="name,role,phone,email", limit="6")
    if people_here:
        dead = happened.dead_numbers(db)
        number = lambda p: f"{p} (this number doesn't work)" if happened.dead_in(p, dead) else p
        lines.append("People on this deal: " + "; ".join(", ".join(str(x) for x in (c.get("name"), c.get("role"), number(c.get("phone")), c.get("email")) if x)
                                                       for c in people_here))
    if people:
        lines.append("What Tom and Chen did on the desk (newest first):")
        lines += [f"- {str(a.get('at') or '')[:10]} {a.get('who')}: {str(a.get('text') or '')[:160]}{happened.TICK_ONLY if happened.TICKED.match(str(a.get('text') or '')) else ''}" for a in people]
    lines.append("Emails (oldest first; OUT = Tom wrote, IN = to Tom):")
    for m in reversed(mail):
        who = re.sub(r"<[^>]*>|\"", "", m.get("sender") or "").strip()
        others = filed.get(m.get("gmail_id"), 1) - 1
        shared = f" [also filed under {others} other deal{'s' if others > 1 else ''} of this broker: it counts here only if it names this business]" if others > 0 else ""
        notice = m.get("checked") == "none"
        way = "NOTICE (automatic) from " + who if notice else "IN from " + who if m.get("incoming") else "OUT"
        lines.append(f"- {str(m.get('sent_at') or '')[:16].replace('T', ' ')} {way}{shared}: "
                     f"{m.get('subject') or ''} | {clean(m.get('body') or '', 200 if notice else 700)}{claims.note(m)}")
    if not mail:
        lines.append("- none yet")
    debrief = (db.rows("debriefs", business_id=f"eq.{business_id}") or [{}])[0].get("summary")
    if debrief:
        lines.append("After the meeting with the owner (the after-meeting agent's debrief of Tom's notes):")
        lines.append(f"- How it went: {debrief.get('how_it_went', '')}")
        lines += [f"- Learned: {x['fact']} ({x.get('source', '')})" for x in (debrief.get("learned") or [])[:6]]
        if debrief.get("still_missing"):
            lines.append("- Still missing: " + "; ".join(debrief["still_missing"][:5]))
    lines.append("Tasks open on Tom's list now:")
    lines += [f"- id {a.get('id')}: {a.get('title')}{toms.NOTE if toms.own(a) else ''}" for a in tasks] or ["- none"]
    return "\n".join(lines), {"tracking": tracking, "mail": mail, "tasks": tasks, "name": name}


TOMS = re.compile(r" · ((?:Tom|Chen), \d{1,2} [A-Z][a-z]{2}): (.+)$")
KEEP_TOMS_DAYS = 7
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def _perth_day(iso: str) -> tuple[int, str] | None:
    from datetime import datetime, timedelta
    try:
        at = datetime.fromisoformat(str(iso).replace("Z", "+00:00")) + timedelta(hours=8)
    except ValueError:
        return None
    return at.day, MONTHS[at.month - 1]


def compose(note: str, tracking: dict, now: str) -> str:
    """A new step for the deal's note, keeping the line Tom (or Chen) wrote underneath for a week, so it's never lost
    (Tom's note, 16 Dec: Como's "spoke to BR" disappeared when the follow-up went out):
    "Follow-up 2 sent on the site, 16 Dec · Tom, 14 Dec: spoke to BR". Their line is in the History either way."""
    from datetime import datetime, timedelta
    old = (tracking.get("status_note") or "").strip()
    by = tracking.get("status_note_by")
    keep = ""
    if old and by not in (None, "", "Agent"):
        day = _perth_day(tracking.get("status_note_at") or now)
        line = TOMS.sub(lambda m: f"; {m.group(2)}", old)  # Tom re-saved a note that already had his old line in it
        keep = f"{by}, {day[0]} {day[1]}: {line}" if day else ""
        written = tracking.get("status_note_at") or now
    elif (mine := TOMS.search(old)):
        keep = f"{mine.group(1)}: {mine.group(2)}"
        written = None
        found = re.match(r"\w+, (\d{1,2}) ([A-Z][a-z]{2})$", mine.group(1))
        if found:
            today = datetime.fromisoformat(now.replace("Z", "+00:00"))
            year = today.year if MONTHS.index(found.group(2)) <= today.month - 1 else today.year - 1
            written = f"{year}-{MONTHS.index(found.group(2)) + 1:02d}-{int(found.group(1)):02d}T00:00:00+08:00"
    else:
        return note
    try:
        age = datetime.fromisoformat(now.replace("Z", "+00:00")) - datetime.fromisoformat(str(written).replace("Z", "+00:00"))
        if age > timedelta(days=KEEP_TOMS_DAYS):
            return note
    except (TypeError, ValueError):
        pass
    room = 200 - len(note) - 3
    return f"{note} · {keep[:room]}" if keep and room > 20 else note


def note_fields(tracking: dict, note: str, now: str) -> dict:
    """The tracking fields for an agent's new note, Tom's line kept under it."""
    return {"status_note": compose(note, tracking or {}, now), "status_note_by": "Agent", "status_note_at": now}


def set_note(db, business_id: str, tracking: dict, note: str, email_at: str, agent: str, now: str) -> bool:
    """Write the deal card's status note for an agent, from an email. Notes only move forward: one written after that
    email stays (Tom's, or the Sender's "Follow-up 2 sent", which the tracker once turned back into "Enquiry sent").
    When a newer email moves it on, Tom's own line is kept under the new step. True when the note changed."""
    note = (note or "").strip()[:120]
    current = (tracking.get("status_note") or "").strip().lower()
    if not note or current == note.lower() or current.startswith(note.lower() + " · "):
        return False
    if tracking.get("status_note") and str(email_at or "") <= str(tracking.get("status_note_at") or ""):
        return False
    fields = note_fields(tracking, note, now)
    db.patch("tracking", {"business_id": f"eq.{business_id}"}, fields)
    tracking.update(fields)
    db.log(business_id, f"Updated the note: {fields['status_note']}", agent=agent)
    return True
