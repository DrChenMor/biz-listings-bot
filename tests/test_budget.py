"""The AI budget: the same sums as web/tests/ai-cost.test.ts, the check before each call, and the reader using it."""
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from bizbot import budget
from bizbot.broker import AgentError, reader

HAIKU = {"model": "claude-haiku-5-5", "provider": "anthropic", "input": 0.10, "output": 0.50, "cache_read": 0.01, "cache_write": 0.125,
         "long_over": 100000, "long_input": 0.50, "long_output": 2.50}
SONNET = {"model": "claude-sonnet-5-5", "provider": "anthropic", "input": 2, "output": 10, "cache_read": 0.10, "cache_write": 2.5,
          "long_over": None, "long_input": None, "long_output": None}


def test_each_provider_usage_lands_in_four_buckets_that_never_overlap():
    assert budget.normalise_usage("anthropic", {"input_tokens": 100, "output_tokens": 50, "cache_read_input_tokens": 900, "cache_creation_input_tokens": 10}) == \
        {"input": 100, "output": 50, "cache_read": 900, "cache_write": 10}
    # OpenAI counts cached tokens inside the prompt: 17,903 with 17,817 cached is 86 new.
    assert budget.normalise_usage("openai", {"prompt_tokens": 17903, "completion_tokens": 40, "prompt_tokens_details": {"cached_tokens": 17817}}) == \
        {"input": 86, "output": 40, "cache_read": 17817, "cache_write": 0}
    assert budget.normalise_usage("openai", {"input_tokens": 500, "output_tokens": 9, "input_tokens_details": {"cached_tokens": 200}})["input"] == 300
    # Gemini's thinking tokens are billed as output.
    assert budget.normalise_usage("google", {"promptTokenCount": 1000, "cachedContentTokenCount": 400, "candidatesTokenCount": 30, "thoughtsTokenCount": 70}) == \
        {"input": 600, "output": 100, "cache_read": 400, "cache_write": 0}
    assert budget.normalise_usage("anthropic", None) == {"input": 0, "output": 0, "cache_read": 0, "cache_write": 0}


def test_cost_counts_cache_at_its_own_rate_and_says_what_caching_saved():
    cost, saved = budget.cost_of(SONNET, {"input": 1000, "output": 500, "cache_read": 10000, "cache_write": 0})
    assert cost == pytest.approx((1000 * 2 + 500 * 10 + 10000 * 0.10) / 1e6)
    assert saved == pytest.approx(10000 * (2 - 0.10) / 1e6)


def test_a_long_prompt_costs_the_long_rate():
    short, _ = budget.cost_of(HAIKU, {"input": 100000, "output": 1000, "cache_read": 0, "cache_write": 0})
    long, _ = budget.cost_of(HAIKU, {"input": 100001, "output": 1000, "cache_read": 0, "cache_write": 0})
    assert short == pytest.approx((100000 * 0.10 + 1000 * 0.50) / 1e6)
    assert long == pytest.approx((100001 * 0.50 + 1000 * 2.50) / 1e6, abs=1e-6), "costs are kept to a millionth of a dollar"


def test_the_worst_case_is_full_price_input_and_every_allowed_output_token():
    assert budget.worst_case(SONNET, 10000, 4000) == pytest.approx((10000 * 2 + 4000 * 10) / 1e6)


def test_the_month_starts_at_midnight_in_perth():
    late_on_the_31st_utc = datetime(2026, 12, 31, 17, 0, tzinfo=timezone.utc)  # 1 Jan, 1am in Perth
    assert budget.month_start(late_on_the_31st_utc).isoformat() == "2027-01-01T00:00:00+08:00"
    assert budget.month_start(datetime(2026, 12, 8, 15, 0, tzinfo=timezone.utc)).isoformat() == "2026-12-01T00:00:00+08:00"


CAPS = [{"helper": "all", "monthly_usd": 20, "enabled": True}]


def test_decide_stops_a_run_that_could_pass_the_cap_and_fails_closed():
    assert budget.decide("Reply reader", CAPS, 19.0, 0, 0.5) is None
    assert "cap of $20.00 would be passed" in budget.decide("Reply reader", CAPS, 19.6, 0, 0.5)
    assert "No monthly AI cap" in budget.decide("Reply reader", [], 0, 0, 0.01)
    assert "switched off" in budget.decide("Reply reader", [{**CAPS[0], "enabled": False}], 0, 0, 0.01)
    assert "Reply reader is switched off" in budget.decide("Reply reader", CAPS + [{"helper": "Reply reader", "monthly_usd": None, "enabled": False}], 0, 0, 0.01)
    assert "Reply reader's monthly cap of $1.00" in budget.decide("Reply reader", CAPS + [{"helper": "Reply reader", "monthly_usd": 1, "enabled": True}], 2, 0.9, 0.2)


class FakeDb:
    def __init__(self, prices=(SONNET,), caps=CAPS, runs=(), broken=False):
        self.tables = {"ai_prices": list(prices), "ai_caps": list(caps), "ai_runs": [dict(r) for r in runs]}
        self.broken = broken

    def rows(self, table, **filters):
        if self.broken:
            raise AgentError("The database refused that (HTTP 503)")
        rows = self.tables[table]
        if table == "ai_prices":
            return [r for r in rows if f"eq.{r['model']}" == filters.get("model")]
        if table == "ai_runs" and filters.get("status") == "eq.blocked":
            return [r for r in rows if r["status"] == "blocked" and f"eq.{r['note']}" == filters.get("note")]
        if table == "ai_runs":
            return [r for r in rows if r["status"] != "blocked"]
        return rows

    def add(self, table, row):
        if self.broken:
            raise AgentError("The database refused that (HTTP 503)")
        self.tables[table].append(row)
        return row


def test_check_returns_the_price_when_there_is_room():
    assert budget.Budget(FakeDb(runs=[{"helper": "x", "cost_usd": 1, "status": "ok"}])).check("Reply reader", "claude-sonnet-5-5", 1000, 1000)["model"] == "claude-sonnet-5-5"


def test_check_blocks_and_records_it_once():
    db = FakeDb(runs=[{"helper": "x", "cost_usd": 19.99, "status": "ok"}])
    for _ in range(3):
        with pytest.raises(budget.BudgetBlocked, match="would be passed"):
            budget.Budget(db).check("Reply reader", "claude-sonnet-5-5", 10000, 4000)
    assert [r["status"] for r in db.tables["ai_runs"]].count("blocked") == 1


def test_a_model_without_a_price_never_runs():
    with pytest.raises(budget.BudgetBlocked, match="has no price yet"):
        budget.Budget(FakeDb()).check("Reply reader", "gemini-something", 10, 10)


def test_unreadable_records_mean_no_run():
    with pytest.raises(budget.BudgetBlocked, match="couldn't be checked"):
        budget.Budget(FakeDb(broken=True)).check("Reply reader", "claude-sonnet-5-5", 10, 10)


def test_record_saves_the_cost_priced_now():
    db = FakeDb()
    cost = budget.Budget(db).record("Evaluation", SONNET, SimpleNamespace(model_dump=lambda: {"input_tokens": 1000, "output_tokens": 100}), "b1")
    row = db.tables["ai_runs"][-1]
    assert cost == pytest.approx((1000 * 2 + 100 * 10) / 1e6)
    assert (row["helper"], row["model"], row["business_id"], row["input_tokens"], row["status"]) == ("Evaluation", "claude-sonnet-5-5", "b1", 1000, "ok")


class FakeClaude:
    def __init__(self, text='{"plain": true}'):
        self.text, self.streamed = text, 0
        self.messages = self

    def count_tokens(self, **_):
        return SimpleNamespace(input_tokens=1200)


class Stream:
    def __init__(self, message):
        self.message = message

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def get_final_message(self):
        return self.message


def _claude(text='{"plain": true}'):
    claude = FakeClaude(text)
    message = SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=text)], usage={"input_tokens": 1200, "output_tokens": 80})

    def stream(**_):
        claude.streamed += 1
        return Stream(message)
    claude.stream = stream
    return claude


def test_the_reader_asks_claude_only_inside_the_budget():
    db, claude = FakeDb(prices=[{**SONNET}]), _claude()
    assert reader._ask(claude, "claude-sonnet-5-5", "s", [{"type": "text", "text": "hi"}], {}, 4000, budget.Budget(db), "NDA check", "b1") == {"plain": True}
    assert claude.streamed == 1
    assert db.tables["ai_runs"][-1]["cost_usd"] == pytest.approx((1200 * 2 + 80 * 10) / 1e6)


def test_the_reader_doesnt_call_claude_when_the_cap_says_no():
    db, claude = FakeDb(runs=[{"helper": "x", "cost_usd": 20, "status": "ok"}]), _claude()
    with pytest.raises(budget.BudgetBlocked):
        reader._ask(claude, "claude-sonnet-5-5", "s", [{"type": "text", "text": "hi"}], {}, 4000, budget.Budget(db), "NDA check", "b1")
    assert claude.streamed == 0


def test_the_reader_needs_a_budget():
    with pytest.raises(AgentError, match="No AI budget"):
        reader._ask(_claude(), "claude-sonnet-5-5", "s", [], {}, 4000, None, "NDA check", None)
