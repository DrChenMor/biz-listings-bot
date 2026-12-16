/**
 * Starts the FlipHTML5 bot on GitHub straight away, so a pasted link becomes a PDF in a few minutes. Needs
 * GITHUB_DISPATCH_TOKEN: a fine-grained token for the biz-listings-bot repository with "Actions: read and write" and
 * nothing else. Without it the bot still runs on its own every 15 minutes. Server only.
 */
const REPO = process.env.GITHUB_REPO || "DrChenMor/biz-listings-bot";

export function canStartBot(): boolean {
  return Boolean(process.env.GITHUB_DISPATCH_TOKEN);
}

/** Ask GitHub to run flipbook.yml now. True when GitHub accepted; a refusal is returned, never thrown. */
export async function startFlipbookBot(): Promise<{ started: boolean; problem?: string }> {
  return startWorkflow("flipbook.yml");
}

/** Ask GitHub to run one of the bot's workflows now (same token, same rules). */
export async function startWorkflow(file: string, inputs?: Record<string, string>): Promise<{ started: boolean; problem?: string }> {
  if (!canStartBot()) return { started: false };
  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${file}/dispatches`, {
      method: "POST", cache: "no-store",
      headers: {
        Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`, Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json",
      },
      body: JSON.stringify(inputs ? { ref: "main", inputs } : { ref: "main" }),
    });
    return response.status === 204 ? { started: true } : { started: false, problem: `GitHub said HTTP ${response.status}: ${(await response.text()).slice(0, 200)}` };
  } catch (e) {
    return { started: false, problem: e instanceof Error ? e.message : String(e) };
  }
}

const WAKE_EVERY_MINUTES = 30;

/**
 * The agents' heartbeat. GitHub's own 30-minute timer for agent-replies.yml often fires only a few times a day, so the
 * email copier in Tom's Gmail (every 5 minutes, through /api/drafts) calls this: once 30 minutes have passed since the
 * last wake, it starts the agents. The time is kept in settings, so two calls a second apart start one run.
 */
export async function wakeAgentsIfDue(): Promise<void> {
  await wake("agents_woken_at", WAKE_EVERY_MINUTES, "Heartbeat", "Couldn't wake the agents on their 30-minute heartbeat", "/api/drafts");
}

/**
 * Tom changed something the agents react to (a stage, the status note, a task he said wasn't needed): they run now,
 * not at the next half hour. At most one start a minute; GitHub keeps one run going and one waiting, and a run that
 * is starting reads the desk after its first minute, so a burst of edits is all seen.
 */
export async function wakeAgentsNow(who: string, path: string): Promise<void> {
  await wake("agents_nudged_at", 1, who, "Couldn't start the agents after Tom's change", path);
}

async function wake(key: string, minutes: number, who: string, problem: string, path: string): Promise<void> {
  if (!canStartBot()) return;
  const { db } = await import("./db");
  const { data } = await db().from("settings").select("value").eq("key", key).maybeSingle();
  if (data && Date.now() - Date.parse(data.value) < minutes * 60_000) return;
  const now = new Date().toISOString();
  // Claim this wake first: only the call whose update finds the old time starts the run.
  const claim = data
    ? await db().from("settings").update({ value: now, updated_at: now, updated_by: who }).eq("key", key).eq("value", data.value).select("key")
    : await db().from("settings").insert({ key, value: now, updated_by: who }).select("key");
  if (claim.error || !claim.data?.length) return;
  const woke = await startWorkflow("agent-replies.yml");
  if (woke.problem) {
    const { logEvent } = await import("./log");
    await logEvent("problem", problem, woke.problem, who, path);
  }
}
