"""Maia's check-up: every cloud run she reads the agents' run log and the desk for work that is stuck, with no AI (it
costs nothing). What she finds goes on the Agents tab. A fault in the code (an agent that broke twice in a row)
becomes a dev task: the coder agent can try a fix as a pull request for Chen to review, and never merges it.

Problems are counted, never quoted: a dev task holds the agent's name, the error's type and the code lines it passed
through, so it can go into a public pull request without a deal's details."""
import json
import os
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import away, tries

HEALTH_KEY = "desk_health"
TASKS_KEY = "dev_tasks"
CODER_KEY = "coder"  # "on": Maia hands new dev tasks to the coder herself; otherwise Chen presses the button
CODER_GAP = timedelta(hours=12)  # one coder run at a time, at most two a day
PERTH = ZoneInfo("Australia/Perth")
KEEP_TASKS = 40

# The agents that run in the cloud every 30 minutes, with Maia: an error twice running is a fault in the code.
CLOUD = ("Mail sorter", "Reply reader", "Sent check", "Deal tracker", "Margaret", "Reply writer", "Task router",
         "Follow-ups", "Starter", "Coach", "Maia", "Document reader", "After-meeting agent", "NDA checker", "Sender (cloud)")


def _at(value) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def _load(db, key: str, empty):
    row = (db.rows("settings", key=f"eq.{key}") or [{}])[0]
    try:
        value = json.loads(row.get("value") or "null")
    except ValueError:
        return empty
    return value if isinstance(value, type(empty)) else empty


def _save(db, key: str, value) -> None:
    db.save("settings", {"key": key, "value": json.dumps(value)}, "key")


def problems(db, now: datetime) -> list[dict]:
    """Everything that looks wrong right now. kind "code": a fault for the coder; "ops": something to switch on or
    look at (the Mac asleep, the Gmail script stopped); "stuck": work waiting too long."""
    found = []
    since = (now - timedelta(hours=8)).isoformat()
    runs = db.rows("app_log", path="eq.agent", at=f"gte.{since}", order="at.desc", limit="600", select="who,kind,what,detail,at")
    by_agent: dict[str, list[dict]] = {}
    for r in runs:
        by_agent.setdefault(r.get("who") or "", []).append(r)
    for agent, rows in by_agent.items():
        if len(rows) >= 2 and all(r["kind"] == "error" for r in rows[:2]):
            detail = rows[0].get("detail") or ""
            in_a_row = next((n for n, r in enumerate(rows) if r["kind"] != "error"), len(rows))
            found.append({"key": f"broke:{agent}:{detail.split(':')[0]}", "kind": "code", "agent": agent,
                          "what": f"{agent} broke on its last {in_a_row} runs", "detail": detail})

    perth = now.astimezone(PERTH)
    queued = db.rows("enquiries", status="eq.Queued", select="id,updated_at")
    old = [q for q in queued if (_at(q.get("updated_at")) or now) < now - timedelta(hours=2)]
    # Chen away: his Mac is likely off, and the queue waits for it on purpose (it catches up when he's back).
    # A Sender that ran in the last hour is awake: either it's working through the queue, or it's breaking,
    # which is its own problem above (the Dashboard says so too).
    sender = by_agent.get("Sender") or []
    awake = bool(sender) and (_at(sender[0]["at"]) or now) > now - timedelta(minutes=70)
    for p in found:
        if p["agent"] == "Sender" and queued:
            p["what"] = f"The Mac Sender broke on its last {p['what'].split()[-2]} runs, and {len(queued)} {'enquiry is' if len(queued) == 1 else 'enquiries are'} waiting"
    if old and not awake and 10 <= perth.hour < 20 and not away.away_now(db, "Chen", now):
        found.append({"key": "mac_sender", "kind": "ops", "agent": "Sender",
                      "what": f"{len(old)} enquiries have waited over 2 hours to send: the Mac Sender may be asleep or off"})
    sending = [e for e in db.rows("enquiries", status="eq.Sending", select="id,updated_at") if (_at(e.get("updated_at")) or now) < now - timedelta(hours=1)]
    if sending:
        found.append({"key": "sending_stuck", "kind": "stuck", "agent": "Sender",
                      "what": f"{len(sending)} enquiries have said Sending for over an hour: check the deal and tick it done if it went"})

    unsorted = db.rows("mail", incoming="eq.true", checked="is.null", saved_at=f"lt.{(now - timedelta(hours=2)).isoformat()}",
                       sent_at=f"gt.{(now - timedelta(days=3)).isoformat()}", select="gmail_id", limit="50")
    if unsorted:
        found.append({"key": "sorter_behind", "kind": "stuck", "agent": "Mail sorter",
                      "what": f"{len(unsorted)} emails from the last 3 days aren't sorted after 2 hours"})
    unplanned = db.rows("mail", incoming="eq.true", plan="is.null", checked="in.(this,unsure)",
                        saved_at=f"lt.{(now - timedelta(hours=4)).isoformat()}", sent_at=f"gt.{(now - timedelta(days=3)).isoformat()}",
                        select="gmail_id", limit="50")
    if unplanned:
        found.append({"key": "margaret_behind", "kind": "stuck", "agent": "Margaret",
                      "what": f"{len(unplanned)} emails have no plan from Margaret after 4 hours"})
    woke = _at(((db.rows("settings", key="eq.inbox_agent_at") or [{}])[0]).get("value") or "")
    if woke and woke < now - timedelta(hours=2):
        found.append({"key": "gmail_script", "kind": "ops", "agent": "Margaret",
                      "what": "The Gmail script hasn't called the desk for over 2 hours: Margaret's 5-minute run and the email copy may have stopped"})
    last_saved = db.rows("mail", order="saved_at.desc", limit="1", select="saved_at")
    if last_saved and (_at(last_saved[0].get("saved_at")) or now) < now - timedelta(hours=30):
        found.append({"key": "copier_quiet", "kind": "ops", "agent": "Email copier",
                      "what": "No email has reached the desk for over a day: check the Gmail copier script"})
    failed = db.rows("drafts", status="eq.failed", made_at=f"gt.{(now - timedelta(days=3)).isoformat()}", select="id")
    if failed:
        found.append({"key": "drafts_failed", "kind": "stuck", "agent": "Reply writer",
                      "what": f"{len(failed)} emails couldn't be put in Gmail's drafts in the last 3 days"})
    waiting = [w for w in tries.load(db).values() if (_at(w.get("failing_since")) or now) < now - timedelta(hours=2)]
    if waiting:
        found.append({"key": "replies_failing", "kind": "stuck", "agent": "Reply reader",
                      "what": f"{len(waiting)} broker {'email has' if len(waiting) == 1 else 'emails have'} failed for over 2 hours: the agent keeps trying, and gives Tom a task if it can't"})
    links = db.rows("link_saves", status="eq.failed", made_at=f"gt.{(now - timedelta(days=3)).isoformat()}", select="id")
    if links:
        found.append({"key": "links_failed", "kind": "stuck", "agent": "Link fetcher",
                      "what": f"{len(links)} linked files couldn't be saved to Drive in the last 3 days"})
    wrong = db.rows("agent_lessons", answer="eq.no", kind="neq.wording", at=f"gt.{(now - timedelta(days=1)).isoformat()}", select="id,kind")
    if wrong:
        found.append({"key": "not_right", "kind": "ops", "agent": "Tom",
                      "what": f"said {len(wrong)} things weren't right in the last day: the agents learn from them; see the Lessons page"})
    return found


def last_runs(db, now: datetime) -> dict:
    """Each agent's latest run, for the Agents tab."""
    runs = db.rows("app_log", path="eq.agent", at=f"gte.{(now - timedelta(days=8)).isoformat()}", order="at.desc", limit="2000",
                   select="who,kind,what,at")
    out = {}
    for r in runs:
        out.setdefault(r.get("who") or "", {"at": r["at"], "ok": r["kind"] == "run", "what": r.get("what") or ""})
    return out


def add_tasks(db, found: list[dict], now: datetime) -> list[dict]:
    """New dev tasks for faults in the code, once each while open."""
    tasks = _load(db, TASKS_KEY, [])
    open_keys = {t["key"] for t in tasks if t.get("status") in ("new", "coding", "pr")}
    added = []
    for p in found:
        if p["kind"] != "code" or p["key"] in open_keys:
            continue
        task = {"id": f"{now:%Y%m%d%H%M}-{len(tasks) + 1}", "key": p["key"], "agent": p["agent"], "status": "new", "at": now.isoformat(),
                "title": f"Fix: {p['what']}", "detail": p.get("detail") or ""}
        tasks.append(task)
        added.append(task)
    if added:
        _save(db, TASKS_KEY, tasks[-KEEP_TASKS:])
    return added


def start_coder(db, now: datetime, dispatch=None) -> str | None:
    """With the coder switched on, the oldest new dev task goes to it (one at a time, at most every 12 hours)."""
    if ((db.rows("settings", key=f"eq.{CODER_KEY}") or [{}])[0].get("value") or "") != "on":
        return None
    tasks = _load(db, TASKS_KEY, [])
    if any(t.get("status") == "coding" for t in tasks):
        return None
    last = max((_at(t.get("coder_at")) or datetime.min.replace(tzinfo=timezone.utc) for t in tasks), default=None)
    if last and last > now - CODER_GAP:
        return None
    task = next((t for t in tasks if t.get("status") == "new"), None)
    if not task:
        return None
    if not (dispatch or github_dispatch)("coder.yml", {"task": task["id"]}):
        return None
    task.update(status="coding", coder_at=now.isoformat(), coder_by="Maia")
    _save(db, TASKS_KEY, tasks)
    return task["id"]


def github_dispatch(workflow: str, inputs: dict) -> bool:
    """Starts a workflow in this repository with the run's own token (GitHub allows a dispatch from it)."""
    import httpx
    token, repo = os.environ.get("GITHUB_TOKEN"), os.environ.get("GITHUB_REPOSITORY")
    if not token or not repo:
        return False
    r = httpx.post(f"https://api.github.com/repos/{repo}/actions/workflows/{workflow}/dispatches",
                   headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
                   json={"ref": "main", "inputs": inputs}, timeout=20)
    return r.status_code == 204


def check(db, now: datetime | None = None, dispatch=None) -> dict:
    now = now or datetime.now(timezone.utc)
    found = problems(db, now)
    added = add_tasks(db, found, now)
    coder = start_coder(db, now, dispatch)
    health = {"at": now.isoformat(), "problems": found, "runs": last_runs(db, now)}
    _save(db, HEALTH_KEY, health)
    return {"problems": len(found), "dev_tasks": len(added), "coder": coder}


def words(result: dict) -> str:
    return (f"checked the desk: {result['problems']} problems, {result['dev_tasks']} new dev tasks"
            + (f", and handed dev task {result['coder']} to the coder" if result.get("coder") else "") + ".")


CODER_RULES = """You are the coder agent for the Deal desk, a small team of AI agents (Python in bizbot/, a Next.js website in
web/) that helps Tom buy small businesses. Maia, the agents' manager, found the fault below in her check-up. Fix it with
the smallest change that does the job, in the agent's own code. Read CLAUDE.md or README files first if there are any.

Rules:
- Add or update a test that fails before your fix and passes after (Python: tests/, run python -m pytest -q; website:
  web/tests, run npm test and npx tsc --noEmit in web/).
- Never touch .github/, secrets, .env files or anything that sends email or messages.
- No long dashes in any text. Plain words in comments.
- If you can't find the cause with confidence, change nothing and say what you found and what you'd check next.
- End with three short lines: the cause, the fix, the test.

The fault:
"""


def coder_prompt(db, task_id: str) -> str:
    task = next((t for t in _load(db, TASKS_KEY, []) if t.get("id") == task_id), None)
    if not task:
        return CODER_RULES + "(the task wasn't found: change nothing)"
    return CODER_RULES + f"{task['title']}\nAgent: {task['agent']}\nWhere it broke (error type, then the code lines it passed through): {task.get('detail') or 'not recorded'}"


def coder_done(db, task_id: str, outcome: str, pr: str, run_url: str) -> None:
    tasks = _load(db, TASKS_KEY, [])
    task = next((t for t in tasks if t.get("id") == task_id), None)
    if not task:
        return
    if pr:
        task.update(status="pr", pr_url=pr)
        db.run_log("Coder", f"opened a pull request for dev task {task_id}: {task['title']}"[:280])
    else:
        task.update(status="new" if outcome == "success" else "failed", coder_note="no change made" if outcome == "success" else "tests failed")
        db.run_log("Coder", f"tried dev task {task_id} and {'changed nothing' if outcome == 'success' else 'the tests failed'}", ok=outcome == "success",
                   detail=run_url)
        if outcome == "success":
            task["status"] = "nofix"
    task["run_url"] = run_url
    _save(db, TASKS_KEY, tasks)
