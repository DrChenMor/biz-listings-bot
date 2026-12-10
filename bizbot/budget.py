"""The AI budget for the bots, for any provider: the same rules and sums as web/lib/ai-cost.ts and web/lib/budget.ts.

Before each AI call the bot checks the caps in ai_caps (one overall monthly cap and an optional cap and switch per
helper) and stops when the call could pass one, when the helper is switched off, when the model has no price in
ai_prices, or when the records can't be read. After the call it records what it cost in ai_runs, priced at that moment.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from .broker import AgentError

ALL = "all"
PERTH = timezone(timedelta(hours=8))


class BudgetBlocked(AgentError):
    """The call didn't run: the budget said no."""


def _n(value) -> int:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0
    return round(number) if number > 0 else 0


def normalise_usage(provider: str, raw) -> dict:
    """Usage as each provider reports it, in four buckets that never overlap: input leaves out cached tokens."""
    u = raw if isinstance(raw, dict) else (raw.model_dump() if hasattr(raw, "model_dump") else {})
    if provider == "anthropic":
        return {"input": _n(u.get("input_tokens")), "output": _n(u.get("output_tokens")),
                "cache_read": _n(u.get("cache_read_input_tokens")), "cache_write": _n(u.get("cache_creation_input_tokens"))}
    if provider == "openai":
        prompt = _n(u.get("prompt_tokens", u.get("input_tokens")))
        details = u.get("prompt_tokens_details") or u.get("input_tokens_details") or {}
        cached = min(prompt, _n(details.get("cached_tokens")))
        return {"input": prompt - cached, "output": _n(u.get("completion_tokens", u.get("output_tokens"))), "cache_read": cached, "cache_write": 0}
    if provider == "google":
        prompt = _n(u.get("promptTokenCount"))
        cached = min(prompt, _n(u.get("cachedContentTokenCount")))
        return {"input": prompt - cached, "output": _n(u.get("candidatesTokenCount")) + _n(u.get("thoughtsTokenCount")),
                "cache_read": cached, "cache_write": 0}
    return {"input": _n(u.get("input", u.get("input_tokens"))), "output": _n(u.get("output", u.get("output_tokens"))),
            "cache_read": _n(u.get("cache_read")), "cache_write": _n(u.get("cache_write"))}


def _rates(price: dict, prompt_tokens: int) -> dict:
    long = price.get("long_over") is not None and prompt_tokens > float(price["long_over"])
    base = float(price["input"])
    rate_in = float(price["long_input"]) if long and price.get("long_input") is not None else base
    scale = rate_in / base if base > 0 else 1
    return {"input": rate_in,
            "output": float(price["long_output"]) if long and price.get("long_output") is not None else float(price["output"]),
            "cache_read": float(price["cache_read"] if price.get("cache_read") is not None else base) * scale,
            "cache_write": float(price["cache_write"] if price.get("cache_write") is not None else base) * scale}


def cost_of(price: dict, usage: dict) -> tuple[float, float]:
    """What a call cost, and what caching saved, in dollars."""
    r = _rates(price, usage["input"] + usage["cache_read"] + usage["cache_write"])
    cost = (usage["input"] * r["input"] + usage["output"] * r["output"] + usage["cache_read"] * r["cache_read"]
            + usage["cache_write"] * r["cache_write"]) / 1e6
    saved = usage["cache_read"] * max(0.0, r["input"] - r["cache_read"]) / 1e6
    return round(cost, 6), round(saved, 6)


def worst_case(price: dict, input_tokens: int, max_output_tokens: int) -> float:
    r = _rates(price, input_tokens)
    return round((_n(input_tokens) * r["input"] + _n(max_output_tokens) * r["output"]) / 1e6, 6)


def month_start(now: datetime) -> datetime:
    """The start of this month in Perth, when the caps reset."""
    perth = now.astimezone(PERTH)
    return perth.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def usd(value: float) -> str:
    v = float(value or 0)
    # Always dollars, like the website: under a cent keeps four decimals, so it can't be misread.
    if 0 < v < 0.0001:
        return "<$0.0001"
    return f"${v:.4f}" if 0 < v < 0.01 else f"${v:.2f}"


def decide(helper: str, caps: list[dict], spent_all: float, spent_helper: float, estimate: float) -> str | None:
    """None when the call may run, otherwise why not. No overall cap set means no."""
    every = next((c for c in caps if c["helper"] == ALL), None)
    own = next((c for c in caps if c["helper"] == helper), None)
    if not every or every.get("monthly_usd") is None:
        return "No monthly AI cap is set. Set one on the AI spending page."
    if not every.get("enabled", True):
        return "All AI helpers are switched off on the AI spending page."
    if own and not own.get("enabled", True):
        return f"{helper} is switched off on the AI spending page."
    cap = float(every["monthly_usd"])
    if spent_all + estimate > cap:
        return f"This month's AI cap of {usd(cap)} would be passed: {usd(spent_all)} spent, and this run could cost up to {usd(estimate)}."
    if own and own.get("monthly_usd") is not None and spent_helper + estimate > float(own["monthly_usd"]):
        mine = float(own["monthly_usd"])
        return f"{helper}'s monthly cap of {usd(mine)} would be passed: {usd(spent_helper)} spent, and this run could cost up to {usd(estimate)}."
    return None


class Budget:
    """The caps, prices and records in the Deal desk database (a bizbot.broker.database.Database)."""

    def __init__(self, db, now=lambda: datetime.now(timezone.utc)):
        self.db, self.now = db, now

    def check(self, helper: str, model: str, input_tokens: int, max_output_tokens: int, business_id: str | None = None) -> dict:
        """The model's price when the call may run; otherwise records the block and raises BudgetBlocked."""
        try:
            prices = self.db.rows("ai_prices", model=f"eq.{model}")
            if not prices:
                raise BudgetBlocked(f"{model} has no price yet, so it can't run. Add its price on the AI spending page.")
            caps = self.db.rows("ai_caps", helper=f"in.({ALL},\"{helper}\")")
            runs = self.db.rows("ai_runs", select="helper,cost_usd", at=f"gte.{month_start(self.now()).isoformat()}", status="neq.blocked")
            spent_all = sum(float(r["cost_usd"] or 0) for r in runs)
            spent_helper = sum(float(r["cost_usd"] or 0) for r in runs if r["helper"] == helper)
            reason = decide(helper, caps, spent_all, spent_helper, worst_case(prices[0], input_tokens, max_output_tokens))
            if reason:
                raise BudgetBlocked(reason)
            return prices[0]
        except BudgetBlocked as blocked:
            self._blocked(helper, model, business_id, str(blocked))
            raise
        except AgentError as problem:
            reason = f"The AI budget couldn't be checked, so nothing ran: {problem}"
            self._blocked(helper, model, business_id, reason)
            raise BudgetBlocked(reason) from problem

    def _blocked(self, helper: str, model: str, business_id: str | None, reason: str) -> None:
        try:
            hour_ago = (self.now() - timedelta(hours=1)).isoformat()
            if self.db.rows("ai_runs", select="id", helper=f"eq.{helper}", status="eq.blocked", note=f"eq.{reason[:500]}", at=f"gte.{hour_ago}", limit="1"):
                return
            self.db.add("ai_runs", {"helper": helper, "provider": "-", "model": model, "business_id": business_id, "status": "blocked", "note": reason[:500]})
        except AgentError:
            pass  # Recording the block must never hide it: the caller still gets BudgetBlocked.

    def record(self, helper: str, price: dict, usage, business_id: str | None = None, status: str = "ok", note: str | None = None) -> float:
        counted = normalise_usage(price["provider"], usage)
        cost, saved = cost_of(price, counted)
        self.db.add("ai_runs", {
            "helper": helper, "provider": price["provider"], "model": price["model"], "business_id": business_id,
            "input_tokens": counted["input"], "output_tokens": counted["output"], "cache_read_tokens": counted["cache_read"],
            "cache_write_tokens": counted["cache_write"], "cost_usd": cost, "saved_usd": saved, "status": status,
            "note": note[:500] if note else None,
        })
        return cost
