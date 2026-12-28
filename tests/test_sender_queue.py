"""One bad enquiry never holds up the rest, and a run that broke is always written down (28 Dec 2026: nine hours of
failed sends stopped on the same enquiry and left no trace)."""
from contextlib import contextmanager
from datetime import datetime, timedelta
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import httpx
import pytest

from bizbot import __main__ as main
from bizbot.broker import AgentError, agent, buyer, forms
from bizbot.broker.buyer import TEST_BUYER
from test_broker import BUSINESS, MemoryDatabase


@pytest.fixture
def desk(monkeypatch):
    @contextmanager
    def browser():
        context = SimpleNamespace(new_page=lambda: None, close=lambda: None)
        yield SimpleNamespace(chromium=SimpleNamespace(launch=lambda headless: SimpleNamespace(new_context=lambda: context, close=lambda: None)))

    monkeypatch.setattr("playwright.sync_api.sync_playwright", browser)
    monkeypatch.setattr(agent, "PAUSE_SECONDS", (0, 0))
    monkeypatch.setattr(agent, "SITE_PAUSE_SECONDS", (0, 0))
    monkeypatch.setattr(buyer, "load", lambda live: TEST_BUYER)
    monkeypatch.setattr(agent, "_read_first", lambda db, business: False)
    db = MemoryDatabase()
    db.tables["businesses"] = [{**BUSINESS, "id": f"b{n}", "site": f"site{n}"} for n in range(1, 7)]
    db.tables["enquiries"] = [{"id": n, "business_id": f"b{n}", "status": "Queued"} for n in range(1, 7)]
    return db


def sender(sent, bad=()):
    def _send(db, page, enquiry, buyer_, live):
        if enquiry["id"] in bad:
            raise AgentError("The database refused that (HTTP 400): details of a deal")
        enquiry["status"] = "Sent"
        sent.append(enquiry["id"])
    return _send


def test_the_queue_goes_on_past_a_bad_enquiry_and_the_run_still_counts_as_broken(desk, monkeypatch):
    sent = []
    monkeypatch.setattr(agent, "_send", sender(sent, bad=(1,)))
    with pytest.raises(AgentError):
        agent.send_queued(desk, True, limit=2)
    assert sent == [2, 3] and desk.tables["enquiries"][0]["status"] == "Queued"


def test_never_more_than_the_limit_in_a_pulse(desk, monkeypatch):
    sent = []
    monkeypatch.setattr(agent, "_send", sender(sent))
    assert agent.send_queued(desk, True, limit=2) == 2 and sent == [1, 2]


def test_a_crash_after_reaching_the_site_uses_up_a_place(desk, monkeypatch):
    sent = []

    def _send(db, page, enquiry, buyer_, live):
        if enquiry["id"] == 1:
            enquiry["status"] = "Needs you"
            raise RuntimeError("the browser closed")
        sender(sent)(db, page, enquiry, buyer_, live)
    monkeypatch.setattr(agent, "_send", _send)
    with pytest.raises(RuntimeError):
        agent.send_queued(desk, True, limit=2)
    assert sent == [2]


def test_an_enquiry_that_cannot_be_checked_waits_and_the_rest_go(desk, monkeypatch):
    sent = []
    monkeypatch.setattr(agent, "_send", sender(sent))

    def read_first(db, business):
        if business["id"] == "b1":
            raise AgentError("The database refused that (HTTP 500)")
        return False
    monkeypatch.setattr(agent, "_read_first", read_first)
    with pytest.raises(AgentError):
        agent.send_queued(desk, True, limit=2)
    assert sent == [2, 3]


def test_a_database_error_is_written_down_without_its_words_and_the_other_agents_still_run(caplog):
    lines = []
    db = SimpleNamespace(run_log=lambda who, text, ok=True, detail=None: lines.append((who, ok, detail)))

    def bad():
        raise AgentError("The database refused that (HTTP 400): Tom's secret deal")
    assert main.run_steps(db, [("Sender", bad), ("Maia", lambda: "fine")]) == ["Sender (AgentError)"]
    assert [(who, ok) for who, ok, _ in lines] == [("Sender", False), ("Maia", True)]
    assert "secret" not in caplog.text + str(lines) and "(HTTP 400)" in caplog.text


def test_the_whole_queue_goes_in_one_run_with_the_sites_taking_turns(desk, monkeypatch):
    for b, site in zip(desk.tables["businesses"], ["x", "x", "x", "y", "y", "z"]):
        b["site"] = site
    sent = []
    monkeypatch.setattr(agent, "_send", sender(sent))
    assert agent.send_queued(desk, True) == 6 and sent == [1, 4, 6, 2, 5, 3]


def test_the_same_site_gets_a_longer_gap_than_the_next_site(monkeypatch):
    waits = []
    monkeypatch.setattr(agent.time, "sleep", waits.append)
    monkeypatch.setattr(agent.time, "monotonic", lambda: 1000.0)
    agent._pause("x", {})
    agent._pause("y", {"x": 1000.0})
    agent._pause("x", {"x": 1000.0})
    agent._pause("x", {"x": 900.0})
    assert len(waits) == 3 and 3 <= waits[0] <= 8 and 20 <= waits[1] <= 45 and 3 <= waits[2] <= 8


def test_a_site_that_wants_a_person_is_left_alone_for_the_rest_of_the_run(desk, monkeypatch):
    for b, site in zip(desk.tables["businesses"], ["x", "x", "y", "x", "y", "y"]):
        b["site"] = site
    sent = []

    def _send(db, page, enquiry, buyer_, live):
        sender(sent)(db, page, enquiry, buyer_, live)
        if enquiry["id"] == 1:
            enquiry.update(status="Needs you", detail=forms.ONLY_A_PERSON)
    monkeypatch.setattr(agent, "_send", _send)
    run = agent.Run()
    agent.send_queued(desk, True, run=run)
    assert sent == [1, 3, 5, 6] and desk.tables["enquiries"][1]["status"] == "Queued"
    assert agent.send_queued(desk, True, run=run) == 0  # nor in the next round of the same run


def test_two_runs_at_once_send_an_enquiry_only_once(desk, monkeypatch):
    pressed = []
    monkeypatch.setattr(agent, "_already_in_touch", lambda db, business_id: "")
    monkeypatch.setattr(agent, "_cannot_approach", lambda business: "")
    monkeypatch.setattr(agent, "_mark_tracking", lambda *a, **k: None)
    monkeypatch.setattr(agent.forms, "approach", lambda *a, **k: pressed.append(1) or forms.Outcome("Sent", "ok"))
    both_read_it = [dict(desk.tables["enquiries"][0]), dict(desk.tables["enquiries"][0])]
    for enquiry in both_read_it:
        agent._send(desk, None, enquiry, TEST_BUYER, True)
    assert pressed == [1] and both_read_it[1]["status"] == "Queued" and desk.tables["enquiries"][0]["status"] == "Sent"


def watching(monkeypatch, desk, start, minutes, arrive=None):
    """Runs the watch on a pretend clock; arrive puts an enquiry in the queue at that second. Returns when rounds ran."""
    clock, rounds = [datetime(2026, 12, 29, *start, tzinfo=ZoneInfo("Australia/Perth"))], []
    begun = clock[0]

    def sleep(seconds):
        clock[0] += timedelta(seconds=seconds)
        if arrive and (clock[0] - begun).total_seconds() == arrive:
            desk.tables["enquiries"].append({"id": 99, "business_id": "b1", "status": "Queued"})
    monkeypatch.setattr(agent.time, "sleep", sleep)

    def round_():
        rounds.append((clock[0] - begun).total_seconds())
        desk.tables["enquiries"].clear()
    agent.watch_queue(desk, minutes, round_, now=lambda: clock[0])
    return rounds


def test_a_new_enquiry_goes_within_seconds_while_the_run_watches(desk, monkeypatch):
    assert watching(monkeypatch, desk, (9, 5), 28, arrive=600) == [0, 600]


def test_a_dropped_connection_does_not_end_the_watch(desk, monkeypatch):
    real, calls = desk.rows, []

    def rows(table, **filters):
        calls.append(1)
        if len(calls) == 1:
            raise httpx.ConnectError("no internet")
        return real(table, **filters)
    monkeypatch.setattr(desk, "rows", rows)
    assert watching(monkeypatch, desk, (9, 5), 1) == [agent.LOOK_SECONDS]


def test_the_scheduled_run_writes_one_line_and_quiet_looks_write_none(desk, monkeypatch):
    desk.tables["enquiries"], desk.tables["app_log"] = [], []
    monkeypatch.setenv("AGENT_SEND_WATCH", "28")
    monkeypatch.setattr("bizbot.broker.database.Database.connect", classmethod(lambda cls: desk))
    monkeypatch.setattr(agent, "watch_queue", lambda db, minutes, round_: [round_() for _ in range(3)])
    assert main.agent_send(None) == 0 and len(desk.tables["app_log"]) == 1


def test_nothing_goes_after_8pm_or_before_8am(desk, monkeypatch):
    assert watching(monkeypatch, desk, (19, 50), 28, arrive=900) == [0]
    assert watching(monkeypatch, desk, (22, 10), 28) == []


def test_an_enquiry_that_broke_is_not_tried_again_in_the_same_run(desk, monkeypatch):
    sent, run = [], agent.Run()
    monkeypatch.setattr(agent, "_send", sender(sent, bad=(1,)))
    with pytest.raises(AgentError):
        agent.send_queued(desk, True, run=run)
    assert run.broke == {1} and agent.send_queued(desk, True, run=run) == 0
