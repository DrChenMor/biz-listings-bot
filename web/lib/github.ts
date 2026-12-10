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
export async function startWorkflow(file: string): Promise<{ started: boolean; problem?: string }> {
  if (!canStartBot()) return { started: false };
  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${file}/dispatches`, {
      method: "POST", cache: "no-store",
      headers: {
        Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`, Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: "main" }),
    });
    return response.status === 204 ? { started: true } : { started: false, problem: `GitHub said HTTP ${response.status}: ${(await response.text()).slice(0, 200)}` };
  } catch (e) {
    return { started: false, problem: e instanceof Error ? e.message : String(e) };
  }
}
