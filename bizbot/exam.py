"""The agents' exam: real moments from the desk where Tom corrected an agent, or it clearly got one right. Each agent does
its job on them again, with the real AI, and code marks the answers. Run it before changing an agent's words or model:

  python -m bizbot exam                 every agent, each question three times
  python -m bizbot exam writer          one agent
  python -m bizbot exam --keep          keep this result as the one to beat

Nothing real is touched. Every question gets its own copy of the desk in memory, put back to how it was at that moment:
emails, notes and tasks that came later are gone, and so are Tom's lessons about that same deal, which would give the
answer away. The agents can't send, save or change anything outside that copy. Only the AI calls are real, and they cost
a few cents in all; that cost is shown here and isn't on the AI spending page.

The questions hold real emails, and this repository is public, so they live only on this computer, in data/exam (never in
git): cases.json (the questions), raw/ (the copy of the desk) and report.md (every answer). What's printed is counts and
names like "writer-03", never a business.

A question passes only when every answer is right. AI answers vary, so "shaky" (right only sometimes) is its own mark.
"""
from __future__ import annotations

import copy
import csv
import fnmatch
import json
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx

from . import gemini
from .config import ROOT
from .broker import meetings, replies, router, secretary, sorter, story, tracker

HOME = ROOT / "data" / "exam"
TIMES = 3
AT_ONCE = 8
AGENTS = {"reader": "Reply reader", "sorter": "Mail sorter", "tracker": "Deal tracker", "router": "Task router",
          "writer": "Reply writer", "margaret": "Margaret"}
# When each row came to be, so a question never sees what happened after it.
WHEN = {"mail": "sent_at", "activity": "at", "drafts": "made_at", "agent_emails": "at", "evaluations": "at", "debriefs": "made_at",
        "meeting_notes": "added_at", "contacts": "added_at", "actions": "created_at", "todo_events": "at"}
# What the desk says about a deal now, which would give the answer away. A question sets what it was then.
MOVED = re.compile(r"(?:The tracker )?[Mm]oved (?:this |the deal |back )?to ([A-Z][\w /]+)")
NOW_ONLY = ("status_note", "status_note_at", "status_note_by", "where_now", "waiting_on", "where_at", "where_stamp", "meeting_on",
            "archived_at", "archived_by")


def _time(value):
    try:
        found = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return found if found.tzinfo else found.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _text(value) -> str:
    return "true" if value is True else "false" if value is False else str(value)


class Memory:
    """The Deal desk's database, in memory: the same calls as broker.database.Database, and no way out of it."""

    def __init__(self, tables: dict[str, list[dict]]):
        self.tables = tables
        self.last = 10_000_000

    @staticmethod
    def _fits(value, test: str) -> bool:
        if test.startswith("not."):
            return (value is not None or test[4:].startswith("is.")) and not Memory._fits(value, test[4:])
        op, _, want = test.partition(".")
        if op == "is":
            return value is None if want == "null" else _text(value) == want
        if value is None:
            return False  # as in SQL: nothing is equal to, or different from, a blank
        text = _text(value)
        if op in ("eq", "neq"):
            return (text == want) == (op == "eq")
        if op == "in":
            return text in next(csv.reader([want.strip("()")], skipinitialspace=True), [])
        if op in ("like", "ilike"):
            one, two = (text.lower(), want.lower()) if op == "ilike" else (text, want)
            return fnmatch.fnmatchcase(one, re.sub(r"([\[?])", r"[\1]", two).replace("%", "*"))
        if op in ("gt", "gte", "lt", "lte"):
            a, b = _time(text), _time(want)
            a, b = (a, b) if a and b else (text, want)
            return {"gt": a > b, "gte": a >= b, "lt": a < b, "lte": a <= b}[op]
        raise ValueError(f"The exam's desk doesn't know the filter {test!r}")

    def _find(self, table: str, filters: dict) -> list[dict]:
        return [r for r in self.tables.setdefault(table, []) if all(self._fits(r.get(k), str(v)) for k, v in filters.items())]

    def rows(self, table: str, select: str = "*", order: str | None = None, limit: str | None = None, **filters) -> list[dict]:
        found = self._find(table, filters)
        for part in reversed((order or "").split(",") if order else []):
            column, _, way = part.partition(".")
            blank, full = [r for r in found if r.get(column) is None], [r for r in found if r.get(column) is not None]
            full.sort(key=lambda r: r[column] if isinstance(r[column], (int, float)) else str(r[column]), reverse=way.startswith("desc"))
            found = blank + full if way.startswith("desc") else full + blank
        return copy.deepcopy(found[:int(limit)] if limit else found)

    def add(self, table: str, row: dict) -> dict:
        self.last += 1
        now = datetime.now(timezone.utc).isoformat()
        made = {"id": self.last, WHEN.get(table, "at"): now, **({"status": "open"} if table == "actions" else {}), **copy.deepcopy(row)}
        self.tables.setdefault(table, []).append(made)
        return copy.deepcopy(made)

    def save(self, table: str, row: dict, key: str) -> None:
        same = [r for r in self.tables.setdefault(table, []) if all(r.get(k) == row.get(k) for k in key.split(","))]
        for r in same:
            r.update(copy.deepcopy(row))
        if not same:
            self.add(table, row)

    def patch(self, table: str, filters: dict, fields: dict) -> None:
        for r in self._find(table, filters):
            r.update(copy.deepcopy(fields))

    def change(self, table: str, row_id: int, **fields) -> None:
        self.patch(table, {"id": f"eq.{row_id}"}, fields)

    def claim(self, table: str, row_id: int, was: str, **fields) -> bool:
        found = self._find(table, {"id": f"eq.{row_id}", "status": f"eq.{was}"})
        self.patch(table, {"id": f"eq.{row_id}", "status": f"eq.{was}"}, fields)
        return bool(found)

    def remove(self, table: str, **filters) -> None:
        gone = [id(r) for r in self._find(table, filters)]
        self.tables[table] = [r for r in self.tables[table] if id(r) not in gone]

    def log(self, business_id: str, text: str, agent=None, story=None, title=None, state: str = "done") -> None:
        self.add("activity", {"business_id": business_id, "who": "Agent", "text": text, "agent": agent, "story": story, "state": state})

    def run_log(self, *args, **more) -> None:
        pass

    def set_status(self, enquiry: dict, status: str, detail: str = "", story=None, agent=None, title=None, **fields) -> None:
        self.change("enquiries", enquiry["id"], status=status, detail=detail, **fields)
        enquiry.update(status=status, detail=detail)


def as_it_was(raw: dict, case: dict) -> Memory:
    """The desk at the moment of the question."""
    business, mail = case["business"], case.get("mail")
    at = _time(case["at"])
    tables = {}
    for table, rows in raw.items():
        when = WHEN.get(table)
        tables[table] = copy.deepcopy([r for r in rows if not when or not r.get(when) or _time(r[when]) <= at or (mail and r.get("gmail_id") == mail)])
    for a in tables.get("actions", []):
        if a.get("status") != "open" and (_time(a.get("decided_at")) or at) > at:
            kept = {k: v for k, v in (a.get("payload") or {}).items() if k not in ("closed_why", "routed", "helped", "told", "followed", "why_not")}
            a.update(status="open", decided_by=None, decided_at=None, payload=kept)
    for d in tables.get("drafts", []):
        if d.get("sent_at") and _time(d["sent_at"]) > at:
            d.update(status="proposed", sent_at=None)
    # Tom's lessons about this deal are the answer: the agent has to get there from everything else it learned.
    tables["agent_lessons"] = [r for r in tables.get("agent_lessons", []) if r.get("business_id") != business]
    tables["todo_events"] = [r for r in tables.get("todo_events", []) if r.get("business_id") != business]
    for m in tables.get("mail", []):
        if mail and m["gmail_id"] == mail:
            m.update(checked=None, about=None, plan=None)
            if case.get("filed_under"):
                m["business_id"] = case["filed_under"]
    moves: dict[str, list] = {}
    for a in sorted(raw.get("activity", []), key=lambda a: str(a.get("at") or "")):
        if (found := MOVED.match(a.get("text") or "")) and found.group(1).strip() in (*story.STAGES, "Passed"):
            moves.setdefault(a["business_id"], []).append((_time(a["at"]), found.group(1).strip()))
    for t in tables.get("tracking", []):  # every deal at the stage it had then: the sorter chooses between the live ones
        before = [stage for when, stage in moves.get(t["business_id"], []) if when <= at]
        if before:
            t["stage"] = before[-1]
        if t.get("archived_at") and _time(t["archived_at"]) > at:
            t.update(archived_at=None, archived_by=None)
        if t["business_id"] == business:
            t.update({k: None for k in NOW_ONLY}, **(case.get("tracking") or {}))
    tables["settings"] = [s for s in tables.get("settings", []) if s["key"] != "meetings"]
    tables["ai_runs"] = []
    return Memory(tables)


def _row(db: Memory, table: str, **filters) -> dict:
    found = db.rows(table, **filters)
    if not found:
        raise LookupError(f"The question needs a {table} row that isn't in the copy")
    return found[0]


def _the_mail(db: Memory, case: dict) -> dict:
    return _row(db, "mail", gmail_id=f"eq.{case['mail']}", business_id=f"eq.{case.get('filed_under') or case['business']}")


def _enquiry(db: Memory, case: dict) -> dict:
    return (db.rows("enquiries", business_id=f"eq.{case['business']}") or [{"id": 0, "business_id": case["business"], "message": ""}])[0]


def _settings(db: Memory) -> dict:
    return {r["key"]: r["value"] for r in db.rows("settings", key="in.(agent_style,agent_signature,booking_link)")}


def reader(db: Memory, case: dict, ask) -> dict:
    out = replies.read(db, _enquiry(db, case), _the_mail(db, case), ask)
    return {**out, "purposes": sorted({x["purpose"] for x in out["links"]}), "text": f"{out['summary']} {out['next_step']}"}


def sort(db: Memory, case: dict, ask) -> dict:
    mail, deals = _the_mail(db, case), sorter.on_the_desk(db)
    result = sorter.sort(db, mail, deals[mail["business_id"]], deals, ask, None, None)
    now = db.rows("mail", gmail_id=f"eq.{mail['gmail_id']}")
    return {"result": result, "deals": [m["business_id"] for m in now], "text": str(now[0].get("about") or "") if now else ""}


def track(db: Memory, case: dict, ask) -> dict:
    business = case["business"]
    text, facts = story.tell(db, business)
    were_open = {a["id"] for a in facts["tasks"]}
    answer = tracker.track(db, business, text, facts, tracker.stamp(facts), ask, _time(case["at"]).astimezone(ZoneInfo("Australia/Perth")).date())
    t = _row(db, "tracking", business_id=f"eq.{business}")
    still = {a["id"] for a in db.rows("actions", business_id=f"eq.{business}", status="eq.open")}
    return {"stage": t.get("stage"), "meeting_on": t.get("meeting_on"), "waiting_on": t.get("waiting_on"), "closed": sorted(were_open - still),
            "meetings": [f"{x['day']} {x.get('time') or ''}" for x in meetings.by_deal(db).get(business, [])],
            "tom_next": str(answer.get("tom_next") or ""), "text": f"{t.get('where_now') or ''} {t.get('status_note') or ''}"}


def route(db: Memory, case: dict, ask) -> dict:
    """Which way the task goes. The email itself is the writer's exam, so nothing is paid for writing it here."""
    def only_sort(db_, helper, *args, **more):
        return {"question": "Can I send this?", "email": "Hi,", "template": "none"} if helper == "Reply writer" else ask(db_, helper, *args, **more)

    task = _row(db, "actions", id=f"eq.{case['task']}")
    kept = {k: v for k, v in (task.get("payload") or {}).items() if k not in ("routed", "helped", "why_not", "closed_why", "writing", "failing")}
    db.change("actions", task["id"], status="open", decided_by=None, decided_at=None, payload=kept, detail=case.get("detail", ""))
    kind = router.route(db, _row(db, "actions", id=f"eq.{task['id']}"), only_sort, _time(case["at"]))
    after = _row(db, "actions", id=f"eq.{task['id']}")
    return {"kind": kind, "stage": _row(db, "tracking", business_id=f"eq.{case['business']}").get("stage"),
            "text": f"{after.get('detail') or ''} {(after.get('payload') or {}).get('closed_why') or ''}"}


def write(db: Memory, case: dict, ask) -> dict:
    steps = {"nda": replies.DONE_STEP["nda"], "meet": replies.DECIDE_STEP["meet"]}
    before = {d["id"] for d in db.rows("drafts")}
    if case.get("task_title"):
        task = {"id": 0, "business_id": case["business"], "title": case["task_title"]}
        replies.email_for_task(db, task, case.get("what") or "", ask)
    else:
        step = steps.get(case.get("step") or "", case.get("step") or "")
        replies.draft(db, _enquiry(db, case), _the_mail(db, case), case.get("summary") or step, _settings(db), ask, step=step)
    made = [d for d in db.rows("drafts") if d["id"] not in before]
    body = made[0]["body"].split("\n\n" + _settings(db).get("agent_signature", "\0"))[0] if made else ""
    return {"written": bool(made), "question": made[0]["question"] if made else "", "to": made[0]["recipients"] if made else [], "first_line": body.strip().split("\n")[0], "text": body}


def margaret(db: Memory, case: dict, ask) -> dict:
    mail = _the_mail(db, case)
    db.patch("mail", {"gmail_id": f"eq.{mail['gmail_id']}"}, {"checked": "this"})
    tracking = _row(db, "tracking", business_id=f"eq.{mail['business_id']}")
    rules = secretary.brain.rules(db, secretary.AGENT) + secretary.lessons(db)
    out = secretary.plan(db, mail, tracking, _settings(db), rules, ask, _time(case["at"]))
    return {**out, "text": f"{out['note']} {out['deal_note']}"}


DO = {"reader": reader, "sorter": sort, "tracker": track, "router": route, "writer": write, "margaret": margaret}


def mark(got: dict, want: dict) -> list[str]:
    """What is wrong with an answer, in words: nothing when it's right.
      says / never   patterns its words must, or must not, have ({"field": "tom_next", ...} looks at another field)
      not_<field>    a value the field must not have
      <field>        the value it must have, or a list of the ones that are fine"""
    wrong = []
    for name, expected in want.items():
        options = expected if isinstance(expected, list) else [expected]
        if name in ("says", "never"):
            for o in options:
                field, pattern = (o["field"], o["pattern"]) if isinstance(o, dict) else ("text", o)
                found = re.search(pattern, str(got.get(field) or ""), re.I)
                if bool(found) != (name == "says"):
                    wrong.append(f"{field} {'never says' if name == 'says' else 'says'} /{pattern}/")
        elif name.startswith("not_"):
            value = got.get(name[4:])
            if any(o in value if isinstance(value, list) else o == value for o in options):
                wrong.append(f"{name[4:]} is {value!r}")
        elif name not in got:
            raise KeyError(f"The question asks about {name!r}, which this agent doesn't answer")
        elif got[name] not in options:
            wrong.append(f"{name} is {got[name]!r}, not {' or '.join(map(repr, options))}")
    return wrong


def sit(raw: dict, case: dict, ask) -> dict:
    """One answer to one question."""
    for last in (False, False, True):
        db = as_it_was(raw, case)
        try:
            got = DO[case["agent"]](db, case, ask)
            wrong = mark(got, case["want"])
        except (gemini.AgentError, httpx.HTTPError) as e:  # the AI's fault; a mistake in a question or in the code is raised
            if not last and (isinstance(e, httpx.HTTPError) or "HTTP" in str(e)):  # Google is busy: that's not the agent's mark
                time.sleep(3)
                continue
            got, wrong = {}, [f"no answer: {e}"]
        break
    return {"got": got, "wrong": wrong, "cost": sum(float(r.get("cost_usd") or 0) for r in db.tables["ai_runs"])}


def run(cases: list[dict], raw: dict, ask=gemini.ask, times: int = TIMES) -> dict[str, dict]:
    """Every question, each one several times. Returns {id: {agent, right, of, answers, cost}}."""
    with ThreadPoolExecutor(AT_ONCE) as pool:
        sat = [(c, [pool.submit(sit, raw, c, ask) for _ in range(times)]) for c in cases]
        out = {}
        for c, waiting in sat:
            answers = [w.result() for w in waiting]
            out[c["id"]] = {"agent": c["agent"], "right": sum(not a["wrong"] for a in answers), "of": times, "answers": answers,
                            "cost": sum(a["cost"] for a in answers)}
    return out


def grade(result: dict) -> str:
    return "steady" if result["right"] == result["of"] else "shaky" if result["right"] else "fails"


def worse(now: dict, kept: dict) -> list[str]:
    """Questions that were steady in the kept result and fail now, or got right less than half as often."""
    share = lambda r: r["right"] / r["of"]
    return sorted(i for i, r in now.items() if i in kept and share(r) < share(kept[i]) and (grade(r) == "fails" or share(r) < share(kept[i]) / 2))


def report(cases: list[dict], results: dict, when: str) -> str:
    """Every question with every answer, for this computer only: it has real names in it."""
    lines = [f"# The agents' exam, {when}", "", "Private: real emails and names. Never in git.", ""]
    for c in cases:
        r = results[c["id"]]
        lines += [f"## {c['id']}: {grade(r)} ({r['right']} of {r['of']})", "", f"{c['why']}", "", f"- Deal {c['business']}, at {c['at']}",
                  f"- Right when: `{json.dumps(c['want'], ensure_ascii=False)}`"]
        for n, a in enumerate(r["answers"], 1):
            lines.append(f"- Answer {n}: {'right' if not a['wrong'] else 'WRONG, ' + '; '.join(a['wrong'])}")
            lines.append("  ```\n  " + json.dumps(a["got"], ensure_ascii=False, indent=1, default=str).replace("\n", "\n  ") + "\n  ```")
        lines.append("")
    return "\n".join(lines)


def main(agent: str | None = None, times: int = TIMES, keep: bool = False, ask=gemini.ask, home: Path = HOME) -> int:
    if not (home / "cases.json").exists():
        print(f"There are no questions on this computer. They're private, so they aren't in git: {home}/cases.json")
        return 2
    if ask is gemini.ask and not gemini.available():
        print("The exam needs GEMINI_API_KEY in this computer's .env.")
        return 2
    logging.getLogger("httpx").setLevel(logging.WARNING)
    cases = [c for c in json.loads((home / "cases.json").read_text()) if not agent or c["agent"] == agent]
    raw = {p.stem: json.loads(p.read_text()) for p in sorted((home / "raw").glob("*.json"))}
    results = run(cases, raw, ask, times)
    print(f"{'Agent':<14}{'Questions':>10}{'Steady':>8}{'Shaky':>7}{'Fails':>7}")
    for key, name in AGENTS.items():
        mine = [grade(r) for r in results.values() if r["agent"] == key]
        if mine:
            print(f"{name:<14}{len(mine):>10}{mine.count('steady'):>8}{mine.count('shaky'):>7}{mine.count('fails'):>7}")
    for what in ("fails", "shaky"):
        if found := [i for i, r in results.items() if grade(r) == what]:
            print(f"{what.capitalize()}: {', '.join(found)}")
    print(f"It cost ${sum(r['cost'] for r in results.values()):.2f} of AI.")
    (home / "report.md").write_text(report(cases, results, datetime.now().strftime("%d %b %Y, %H:%M")))
    kept_file = home / "kept.json"
    kept = json.loads(kept_file.read_text()) if kept_file.exists() else {}
    fell = worse(results, kept)
    if fell:
        print(f"WORSE than the kept result: {', '.join(fell)}")
    if keep or not kept:
        kept_file.write_text(json.dumps({**kept, **{i: {k: r[k] for k in ("agent", "right", "of")} for i, r in results.items()}}, indent=1))
        print("Kept as the result to beat.")
    print(f"Every answer: {home / 'report.md'}")
    return 1 if fell and not keep else 0
