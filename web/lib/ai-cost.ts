/**
 * The money side of the AI helpers, for any provider. Pure helpers with no imports, so the tests need nothing else.
 * bizbot/budget.py does the same sums for the bots: keep the two in step (tests/test_budget.py checks the same cases).
 *
 * Token counts are kept in four separate buckets, as Langfuse does, so nothing is counted twice: `input` never includes
 * cached tokens. Each provider reports usage its own way; normaliseUsage turns it into these buckets.
 */

export type Price = {
  model: string; provider: string; input: number; output: number;
  cache_read: number | null; cache_write: number | null;
  long_over: number | null; long_input: number | null; long_output: number | null;
};

export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number };

export type Cap = { helper: string; monthly_usd: number | null; enabled: boolean };

/** The overall cap's row in ai_caps. */
export const ALL = "all";

const n = (value: unknown) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.round(Number(value)) : 0);

/**
 * Usage as each provider reports it, in the four buckets.
 * - Anthropic: input_tokens already leaves out cache reads and writes.
 * - OpenAI (Chat Completions or Responses): the prompt count includes cached tokens, so they're taken out. Reasoning
 *   tokens are already inside the completion count.
 * - Google Gemini: promptTokenCount includes cached content; thinking tokens are billed as output.
 * - Anything else: { input, output } as given.
 */
export function normaliseUsage(provider: string, raw: Record<string, any> | null | undefined): Usage {
  const u = raw ?? {};
  switch (provider) {
    case "anthropic":
      return { input: n(u.input_tokens), output: n(u.output_tokens), cacheRead: n(u.cache_read_input_tokens), cacheWrite: n(u.cache_creation_input_tokens) };
    case "openai": {
      const prompt = n(u.prompt_tokens ?? u.input_tokens);
      const cached = Math.min(prompt, n(u.prompt_tokens_details?.cached_tokens ?? u.input_tokens_details?.cached_tokens));
      return { input: prompt - cached, output: n(u.completion_tokens ?? u.output_tokens), cacheRead: cached, cacheWrite: 0 };
    }
    case "google": {
      const prompt = n(u.promptTokenCount);
      const cached = Math.min(prompt, n(u.cachedContentTokenCount));
      return { input: prompt - cached, output: n(u.candidatesTokenCount) + n(u.thoughtsTokenCount), cacheRead: cached, cacheWrite: 0 };
    }
    default:
      return { input: n(u.input ?? u.input_tokens), output: n(u.output ?? u.output_tokens), cacheRead: n(u.cache_read), cacheWrite: n(u.cache_write) };
  }
}

/** The rates that apply: a long prompt may cost more, and its cache rates scale with it. */
function rates(price: Price, promptTokens: number) {
  const long = price.long_over != null && promptTokens > price.long_over;
  const input = long && price.long_input != null ? price.long_input : price.input;
  const scale = price.input > 0 ? input / price.input : 1;
  return {
    input, output: long && price.long_output != null ? price.long_output : price.output,
    cacheRead: (price.cache_read ?? price.input) * scale, cacheWrite: (price.cache_write ?? price.input) * scale,
  };
}

/** What a call cost, and what caching saved compared with paying full price for the cached tokens. */
export function costOf(price: Price, usage: Usage): { cost: number; saved: number } {
  const r = rates(price, usage.input + usage.cacheRead + usage.cacheWrite);
  const cost = (usage.input * r.input + usage.output * r.output + usage.cacheRead * r.cacheRead + usage.cacheWrite * r.cacheWrite) / 1e6;
  const saved = (usage.cacheRead * Math.max(0, r.input - r.cacheRead)) / 1e6;
  return { cost: round6(cost), saved: round6(saved) };
}

/** The most a call could cost: every input token at full price and every allowed output token used. */
export function worstCase(price: Price, inputTokens: number, maxOutputTokens: number): number {
  const r = rates(price, inputTokens);
  return round6((n(inputTokens) * r.input + n(maxOutputTokens) * r.output) / 1e6);
}

/** The start of this month in Perth (UTC+8, no daylight saving), when the caps reset. */
export function monthStart(now: Date): Date {
  const perth = new Date(now.getTime() + 8 * 3600e3);
  return new Date(Date.UTC(perth.getUTCFullYear(), perth.getUTCMonth(), 1) - 8 * 3600e3);
}

/** The start of next month in Perth. */
export function nextMonthStart(now: Date): Date {
  const perth = new Date(now.getTime() + 8 * 3600e3);
  return new Date(Date.UTC(perth.getUTCFullYear(), perth.getUTCMonth() + 1, 1) - 8 * 3600e3);
}

/**
 * Whether a call may run. Fails closed: no overall cap set means no. `spent` is this month's spend so far, overall and
 * for this helper; `estimate` is worstCase for the call.
 */
export function decide(a: { helper: string; caps: Cap[]; spentAll: number; spentHelper: number; estimate: number }):
  { ok: true } | { ok: false; reason: string } {
  const all = a.caps.find((c) => c.helper === ALL);
  const own = a.caps.find((c) => c.helper === a.helper);
  if (!all || all.monthly_usd == null) return { ok: false, reason: "No monthly AI cap is set. Set one on the AI spending page." };
  if (!all.enabled) return { ok: false, reason: "All AI helpers are switched off on the AI spending page." };
  if (own && !own.enabled) return { ok: false, reason: `${a.helper} is switched off on the AI spending page.` };
  const over = (cap: number, spent: number, what: string) =>
    ({ ok: false as const, reason: `${what} of ${usd(cap)} would be passed: ${usd(spent)} spent, and this run could cost up to ${usd(a.estimate)}.` });
  if (a.spentAll + a.estimate > Number(all.monthly_usd)) return over(Number(all.monthly_usd), a.spentAll, "This month's AI cap");
  if (own?.monthly_usd != null && a.spentHelper + a.estimate > Number(own.monthly_usd)) {
    return over(Number(own.monthly_usd), a.spentHelper, `${a.helper}'s monthly cap`);
  }
  return { ok: true };
}

/** Where the month is heading at today's pace, and how that sits against the cap. */
export function forecast(spent: number, cap: number, now: Date): { projected: number; day: number; days: number; tone: "ok" | "warn" | "over" } {
  const start = monthStart(now).getTime(), end = nextMonthStart(now).getTime();
  const days = Math.round((end - start) / 86400e3);
  const elapsed = Math.max((now.getTime() - start) / 86400e3, 1);
  const projected = round6((spent / elapsed) * days);
  const tone = spent >= cap || projected > cap ? "over" : spent >= cap * 0.8 || projected > cap * 0.8 ? "warn" : "ok";
  return { projected, day: Math.min(days, Math.floor(elapsed) + 1), days, tone };
}

/**
 * Always in dollars, so a small cost can't be misread: a sum under a cent keeps four decimals ($0.0043), and a real
 * cost never shows as $0.
 */
export function usd(value: number): string {
  const v = Number(value) || 0;
  if (v > 0 && v < 0.0001) return "<$0.0001";
  if (v > 0 && v < 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
