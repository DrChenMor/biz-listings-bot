import assert from "node:assert/strict";
import { test } from "node:test";
import { costOf, decide, forecast, monthStart, nextMonthStart, normaliseUsage, type Price, usd, worstCase } from "../lib/ai-cost.ts";

/** The same cases as tests/test_budget.py, so the website and the bots never disagree about money. */
const HAIKU: Price = { model: "claude-haiku-5-5", provider: "anthropic", input: 0.1, output: 0.5, cache_read: 0.01, cache_write: 0.125, long_over: 100000, long_input: 0.5, long_output: 2.5 };
const SONNET: Price = { model: "claude-sonnet-5-5", provider: "anthropic", input: 2, output: 10, cache_read: 0.1, cache_write: 2.5, long_over: null, long_input: null, long_output: null };
const near = (a: number, b: number, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} isn't ${b}`);

test("each provider's usage lands in four buckets that never overlap", () => {
  assert.deepEqual(normaliseUsage("anthropic", { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 900, cache_creation_input_tokens: 10 }),
    { input: 100, output: 50, cacheRead: 900, cacheWrite: 10 });
  assert.deepEqual(normaliseUsage("openai", { prompt_tokens: 17903, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 17817 } }),
    { input: 86, output: 40, cacheRead: 17817, cacheWrite: 0 }, "OpenAI counts cached tokens inside the prompt");
  assert.equal(normaliseUsage("openai", { input_tokens: 500, output_tokens: 9, input_tokens_details: { cached_tokens: 200 } }).input, 300);
  assert.deepEqual(normaliseUsage("google", { promptTokenCount: 1000, cachedContentTokenCount: 400, candidatesTokenCount: 30, thoughtsTokenCount: 70 }),
    { input: 600, output: 100, cacheRead: 400, cacheWrite: 0 }, "Gemini's thinking is billed as output");
  assert.deepEqual(normaliseUsage("anthropic", null), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
});

test("cost counts cache at its own rate and says what caching saved", () => {
  const { cost, saved } = costOf(SONNET, { input: 1000, output: 500, cacheRead: 10000, cacheWrite: 0 });
  near(cost, (1000 * 2 + 500 * 10 + 10000 * 0.1) / 1e6);
  near(saved, (10000 * (2 - 0.1)) / 1e6);
});

test("a long prompt costs the long rate", () => {
  near(costOf(HAIKU, { input: 100000, output: 1000, cacheRead: 0, cacheWrite: 0 }).cost, (100000 * 0.1 + 1000 * 0.5) / 1e6);
  near(costOf(HAIKU, { input: 100001, output: 1000, cacheRead: 0, cacheWrite: 0 }).cost, (100001 * 0.5 + 1000 * 2.5) / 1e6);
});

test("the worst case is full-price input and every allowed output token", () => {
  near(worstCase(SONNET, 10000, 4000), (10000 * 2 + 4000 * 10) / 1e6);
});

test("the month starts at midnight in Perth", () => {
  assert.equal(monthStart(new Date("2026-12-31T17:00:00Z")).toISOString(), "2026-12-31T16:00:00.000Z", "1am on 1 Jan in Perth is the new month");
  assert.equal(monthStart(new Date("2026-12-08T15:00:00Z")).toISOString(), "2026-11-30T16:00:00.000Z");
  assert.equal(nextMonthStart(new Date("2026-12-08T15:00:00Z")).toISOString(), "2026-12-31T16:00:00.000Z");
});

const CAPS = [{ helper: "all", monthly_usd: 20, enabled: true }];

test("decide stops a run that could pass the cap, and fails closed", () => {
  const ask = (caps: typeof CAPS, spentAll: number, spentHelper: number, estimate: number) => decide({ helper: "Reply reader", caps, spentAll, spentHelper, estimate });
  assert.deepEqual(ask(CAPS, 19, 0, 0.5), { ok: true });
  assert.match((ask(CAPS, 19.6, 0, 0.5) as { reason: string }).reason, /cap of \$20\.00 would be passed/);
  assert.match((ask([], 0, 0, 0.01) as { reason: string }).reason, /No monthly AI cap/);
  assert.match((ask([{ ...CAPS[0], enabled: false }], 0, 0, 0.01) as { reason: string }).reason, /switched off/);
  assert.match((ask([...CAPS, { helper: "Reply reader", monthly_usd: null as unknown as number, enabled: false }], 0, 0, 0.01) as { reason: string }).reason, /Reply reader is switched off/);
  assert.match((ask([...CAPS, { helper: "Reply reader", monthly_usd: 1, enabled: true }], 2, 0.9, 0.2) as { reason: string }).reason, /Reply reader's monthly cap of \$1\.00/);
});

test("the forecast runs today's pace to the end of the month", () => {
  const day8 = new Date("2026-12-08T04:00:00Z"); // midday on the 8th in Perth: 7.5 days in
  const f = forecast(6, 20, day8);
  assert.equal(f.day, 8);
  assert.equal(f.days, 31);
  near(f.projected, (6 / 7.5) * 31, 1e-3);
  assert.equal(f.tone, "over", "$24.80 at this pace is over the cap");
  assert.equal(forecast(2, 20, day8).tone, "ok");
  assert.equal(forecast(2, 9, day8).tone, "warn", "heading for $8.27 of $9: past the 80% line");
});

test("dollars read as people say them", () => {
  assert.equal(usd(6.4), "$6.40");
  assert.equal(usd(0.0042), "$0.0042");
  assert.equal(usd(0.00002), "<$0.0001");
  assert.equal(usd(0), "$0.00");
  assert.equal(usd(1.5), "$1.50");
  assert.equal(usd(0), "$0.00");
});
