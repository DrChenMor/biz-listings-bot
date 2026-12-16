import { dropDevTask, letCoderTry, setCoder } from "@/lib/actions";

export type DevTask = { id: string; title: string; agent: string; status: "new" | "coding" | "pr" | "failed" | "nofix" | "dropped" | "done";
  at: string; detail?: string; pr_url?: string; run_url?: string; coder_note?: string };

const STATUS: Record<string, string> = { new: "New", coding: "The coder is on it", pr: "Fix ready to review", failed: "The coder's fix failed the tests", nofix: "The coder found no safe fix" };

/**
 * Faults Maia found in the agents' code, for Chen. The coder agent (Claude Code on GitHub) can try one: it opens a
 * pull request and never merges, so nothing changes until Chen reviews and merges it.
 */
export function DevTasks({ tasks, coderOn }: { tasks: DevTask[]; coderOn: boolean }) {
  return (
    <div className="devtasks">
      <div className="devtasks-top">
        <h3>Dev tasks for Chen</h3>
        <form action={setCoder}>
          <input type="hidden" name="on" value={coderOn ? "off" : "on"} />
          <button className="plain dark" type="submit">{coderOn ? "The coder starts on its own: switch off" : "Let Maia start the coder on her own"}</button>
        </form>
      </div>
      {tasks.length ? (
        <ul>
          {tasks.map((t) => (
            <li key={t.id}>
              <div><b>{t.title}</b> <span className="lsub">· {STATUS[t.status] ?? t.status}</span></div>
              {t.detail ? <code className="devtask-where">{t.detail}</code> : null}
              <div className="devtask-buttons">
                {t.pr_url ? <a className="qbtn" href={t.pr_url} target="_blank" rel="noreferrer">Review the fix</a> : null}
                {t.status === "new" || t.status === "failed" || t.status === "nofix" ? (
                  <form action={letCoderTry}><input type="hidden" name="id" value={t.id} /><button className="btn" type="submit">Let the coder try</button></form>
                ) : null}
                {t.run_url ? <a className="plain dark" href={t.run_url} target="_blank" rel="noreferrer">The coder&apos;s run</a> : null}
                <form action={dropDevTask}><input type="hidden" name="id" value={t.id} /><button className="plain dark" type="submit">Done or not needed</button></form>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="lsub">None. When an agent breaks twice in a row, Maia writes it up here, and the coder agent can try a fix as a pull request for you to review.</p>}
    </div>
  );
}
