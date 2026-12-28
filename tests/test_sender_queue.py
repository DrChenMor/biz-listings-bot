"""One bad enquiry never holds up the rest, and a run that broke is always written down (28 Dec 2026: nine hours of
failed sends stopped on the same enquiry and left no trace)."""
from contextlib import contextmanager
from types import SimpleNamespace

import pytest

from bizbot import __main__ as main
from bizbot.broker import AgentError, agent, buyer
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
