/**
 * The AI budget for the website's helpers, for any provider. Every AI call goes through withBudget:
 *
 *   const answer = await withBudget({ helper: "Inbox reader", model: "claude-haiku-5-5", inputTokens, maxOutputTokens: 2000, businessId },
 *     async () => { const m = await client.messages.create({...}); return { result: m, usage: m.usage }; });
 *
 * It checks the caps before the call (blocked when the month's cap would be passed, the helper is switched off, the
 * model has no price, or the database can't be read), and records what the call cost after it, priced at that moment.
 * The bots do the same in bizbot/budget.py.
 */
import { ALL, Cap, costOf, decide, forecast, monthStart, normaliseUsage, Price, usd, worstCase } from "./ai-cost";
import { db } from "./db";
import { logEvent } from "./log";

export class BudgetBlocked extends Error {}

/** This month's spend so far, overall and for one helper. Blocked runs cost nothing. */
export async function spentThisMonth(helper?: string): Promise<{ all: number; helper: number }> {
  const { data, error } = await db().from("ai_runs").select("helper, cost_usd").gte("at", monthStart(new Date()).toISOString()).neq("status", "blocked");
  if (error) throw new BudgetBlocked(`The AI spending records couldn't be read, so nothing ran: ${error.message}`);
  let all = 0, mine = 0;
  for (const row of data ?? []) {
    all += Number(row.cost_usd) || 0;
    if (row.helper === helper) mine += Number(row.cost_usd) || 0;
  }
  return { all, helper: mine };
}

/**
 * One line about AI spending, for Today and the morning email, or null when there's nothing worth saying:
 * only when the month is heading near or over the cap, or a run was stopped in the last day.
 */
export async function spendingAlert(): Promise<string | null> {
  const now = new Date();
  const [{ data: runs }, { data: cap }] = await Promise.all([
    db().from("ai_runs").select("at, cost_usd, status").gte("at", monthStart(now).toISOString()),
    db().from("ai_caps").select("monthly_usd, enabled").eq("helper", ALL).maybeSingle(),
  ]);
  const limit = Number(cap?.monthly_usd ?? 0);
  if (!runs || !limit) return null;
  const spent = runs.filter((r) => r.status !== "blocked").reduce((sum, r) => sum + (Number(r.cost_usd) || 0), 0);
  const stopped = runs.filter((r) => r.status === "blocked" && new Date(r.at).getTime() > now.getTime() - 24 * 3600e3).length;
  const f = forecast(spent, limit, now);
  if (f.tone === "ok" && !stopped) return null;
  const pace = f.tone === "ok" ? "" : ` At this pace the month ends at ${usd(f.projected)}${f.tone === "over" ? ", over the cap" : ""}.`;
  const halted = stopped ? ` ${stopped === 1 ? "One AI run was" : `${stopped} AI runs were`} stopped in the last day.` : "";
  return `AI spending: ${usd(spent)} of the ${usd(limit)} monthly cap.${pace}${halted}`;
}

async function priceOf(model: string): Promise<Price> {
  const { data, error } = await db().from("ai_prices").select("*").eq("model", model).maybeSingle();
  if (error) throw new BudgetBlocked(`The AI prices couldn't be read, so nothing ran: ${error.message}`);
  if (!data) throw new BudgetBlocked(`${model} has no price yet, so it can't run. Add its price on the AI spending page.`);
  return data as Price;
}

/** Throws BudgetBlocked, and records the blocked run, when the call may not run. Returns the model's price. */
export async function checkBudget(a: { helper: string; model: string; inputTokens: number; maxOutputTokens: number; businessId?: string | null }): Promise<Price> {
  try {
    const price = await priceOf(a.model);
    const [{ data: caps, error }, spent] = await Promise.all([db().from("ai_caps").select("helper, monthly_usd, enabled").in("helper", [ALL, a.helper]), spentThisMonth(a.helper)]);
    if (error) throw new BudgetBlocked(`The AI caps couldn't be read, so nothing ran: ${error.message}`);
    const verdict = decide({ helper: a.helper, caps: (caps ?? []) as Cap[], spentAll: spent.all, spentHelper: spent.helper, estimate: worstCase(price, a.inputTokens, a.maxOutputTokens) });
    if (!verdict.ok) throw new BudgetBlocked(verdict.reason);
    return price;
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    await recordBlocked(a.helper, a.model, a.businessId ?? null, reason);
    throw e instanceof BudgetBlocked ? e : new BudgetBlocked(reason);
  }
}

/** A blocked run, at most once an hour per helper and reason, so a helper that keeps trying doesn't flood the list. */
async function recordBlocked(helper: string, model: string, businessId: string | null, reason: string): Promise<void> {
  try {
    const { data } = await db().from("ai_runs").select("id").eq("helper", helper).eq("status", "blocked").eq("note", reason.slice(0, 500))
      .gte("at", new Date(Date.now() - 3600e3).toISOString()).limit(1);
    if (data?.length) return;
    await db().from("ai_runs").insert({ helper, provider: "-", model, business_id: businessId, status: "blocked", note: reason.slice(0, 500) });
    await logEvent("problem", `AI helper stopped: ${helper}`, reason);
  } catch {
    // Recording the block must never hide it: the caller still gets the error.
  }
}

/** Records a finished (or failed) call and what it cost. */
export async function recordRun(a: {
  helper: string; price: Price; usage: Record<string, any> | null | undefined; businessId?: string | null; status?: "ok" | "error"; note?: string | null;
}): Promise<number> {
  const usage = normaliseUsage(a.price.provider, a.usage);
  const { cost, saved } = costOf(a.price, usage);
  const { error } = await db().from("ai_runs").insert({
    helper: a.helper, provider: a.price.provider, model: a.price.model, business_id: a.businessId ?? null,
    input_tokens: usage.input, output_tokens: usage.output, cache_read_tokens: usage.cacheRead, cache_write_tokens: usage.cacheWrite,
    cost_usd: cost, saved_usd: saved, status: a.status ?? "ok", note: a.note?.slice(0, 500) ?? null,
  });
  if (error) await logEvent("problem", `Couldn't record an AI run's cost (${a.helper}, ${a.price.model})`, error.message);
  return cost;
}

/** Check, run, record. `call` returns the result and the provider's usage object exactly as the provider sent it. */
export async function withBudget<T>(
  a: { helper: string; model: string; inputTokens: number; maxOutputTokens: number; businessId?: string | null },
  call: () => Promise<{ result: T; usage: Record<string, any> | null | undefined }>,
): Promise<T> {
  const price = await checkBudget(a);
  try {
    const { result, usage } = await call();
    await recordRun({ helper: a.helper, price, usage, businessId: a.businessId });
    return result;
  } catch (e) {
    // A failed call may still have been billed in part; with no usage to go on it's recorded at no cost.
    await recordRun({ helper: a.helper, price, usage: (e as { usage?: Record<string, any> })?.usage, businessId: a.businessId, status: "error",
      note: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
