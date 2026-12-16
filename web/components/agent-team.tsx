import { db } from "@/lib/db";

/** The agents, each with one small job. They talk through the database and ask Tom when they're not sure. */
export const TEAM: { name: string; icon: string; job: string; brain: "cheap" | "strong" | "deep" | "none"; reads: string; asks: string; helper?: string }[] = [
  { name: "Mail sorter", icon: "📬", helper: "Mail sorter", brain: "cheap",
    job: "Checks each broker email is about the deal it was filed under. One broker writes about many listings, so it moves an email to the right deal or sets it aside.",
    reads: "The subject and the start of the email, and the names of your deals. No AI when the email names the deal.",
    asks: "When it can't tell which business an email is about." },
  { name: "Reply reader", icon: "👀", helper: "Reply reader", brain: "cheap",
    job: "Reads each broker reply: did they send an NDA, documents, a link or a question?",
    reads: "The new email only.", asks: "Never: it hands what it found to the others." },
  { name: "Reply writer", icon: "✍️", helper: "Reply writer", brain: "strong",
    job: "Writes the next email in your words, starting from your templates.",
    reads: "The deal's story, your templates, your style and what you changed in its earlier drafts.",
    asks: "Every email waits for your yes. Your edits teach it." },
  { name: "NDA checker", icon: "🖊️", helper: "NDA check", brain: "strong",
    job: "Reads an NDA and signs only a plain one.",
    reads: "The NDA.", asks: "When the NDA has anything unusual: you sign those." },
  { name: "Link fetcher", icon: "🔗", brain: "none",
    job: "Saves the files from a broker's links into the deal's Drive folder. A FlipHTML5 flipbook is saved as a PDF.",
    reads: "The links in the email.", asks: "When a link needs a sign-in or won't download." },
  { name: "Document reader", icon: "📄", helper: "Document reader", brain: "strong",
    job: "Reads the IM, P&Ls and lease in the Drive folder and writes the summary.",
    reads: "The files (big picture PDFs are shrunk first, to keep the cost down).", asks: "When the files can't be read." },
  { name: "Deal analyst", icon: "🧠", helper: "Deal analyst", brain: "strong",
    job: "Says what it thinks of the deal: meet the owner, ask for more, build the bundle or pass.",
    reads: "The summary, the deal's story and your past decisions.", asks: "Always: the decision is yours, and the email for it is ready the moment you choose." },
  { name: "After-meeting agent", icon: "🤝", helper: "Meeting analyst", brain: "deep",
    job: "Turns your meeting notes or transcript into a debrief and fills what it can of the Deal Analysis, with sources.",
    reads: "Your notes, the seller's answers in the emails and the document summary.",
    asks: "For your notes after a meeting. Nothing goes into the worksheet until you press the button." },
  { name: "Deal tracker", icon: "🧭", helper: "Deal tracker", brain: "cheap",
    job: "Keeps each deal's \"where we stand\" up to date and closes tasks that are no longer needed.",
    reads: "Only deals that changed since it last looked.", asks: "Never: it tidies, and writes down why." },
  { name: "Follow-ups", icon: "⏰", brain: "none",
    job: "Follows up a broker who hasn't answered: 5, 12 and 20 days after the approach, as a new enquiry on the listing's site. Each one updates the deal's date and note.",
    reads: "The dates of the approach, the last follow-up and the last reply.", asks: "After the last follow-up with no answer: call them, or pass? Sites it can't use stay on your list." },
  { name: "Inbox agent", icon: "📥", helper: "Inbox agent", brain: "strong",
    job: "Your inbox secretary. For each broker email: files the attachments into the deal's Drive folder (making the folder if needed), hands them to the document reader, decides whether you need to see it, and tells you in a line. In Gmail it labels each email under its deal and moves the ones the agents have covered out of your inbox.",
    reads: "The email, what the reply reader found, what already waits on you, your style guide, your rules and your latest 👍 / Not right.",
    asks: "When only you can answer: it keeps the email in your inbox, labelled Deal desk/Needs you, with a task." },
  { name: "Starter", icon: "🚀", brain: "none",
    job: "When you mark a business Interested, sends the first enquiry on the listing's site.",
    reads: "Your marks, and whether you're already in touch or have the business on the desk under another listing.",
    asks: "When it can't use the site, or it's a business you set aside before." },
  { name: "Task router", icon: "🔀", helper: "Task router", brain: "cheap",
    job: "Reads each task you type on a deal and hands it to the agent that can do it: an email, reading the documents again, a follow-up, a first enquiry, or a meeting date.",
    reads: "Your task and where the deal stands.", asks: "Emails wait for your yes. What the agents can't do (a call, a decision) stays with you, saying why." },
  { name: "Coach", icon: "🎓", helper: "Coach", brain: "strong",
    job: "Once a week, reads your answers and suggests rules for the team.",
    reads: "Your yes, no and changes, and your \"not needed\" reasons.", asks: "Always: a rule counts only once you say yes on Lessons." },
];

const BRAIN = { cheap: "Cheap AI", strong: "Strong AI", deep: "Strong AI, thinks harder", none: "No AI" };

export async function AgentTeam() {
  const since = new Date();
  since.setUTCDate(1);
  since.setUTCHours(0, 0, 0, 0);
  const [{ data: runs }, { count: lessons }] = await Promise.all([
    db().from("ai_runs").select("helper, cost_usd").gte("at", since.toISOString()).eq("status", "ok").limit(5000),
    db().from("agent_lessons").select("id", { count: "exact", head: true }),
  ]);
  const used = (helper?: string) => (runs ?? []).filter((r) => r.helper === helper);
  const total = (runs ?? []).reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0);
  return (
    <section className="team">
      <h2>The agent team</h2>
      <p className="lsub">
        Small agents with one job each. They pass work to each other through the desk and ask you when they aren&apos;t sure.
        They learn from your {lessons ?? 0} answers and your &quot;not needed&quot; notes. AI this month: ${total.toFixed(2)}.
      </p>
      <ul className="team-grid">
        {TEAM.map((a) => {
          const mine = used(a.helper);
          const cost = mine.reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0);
          return (
            <li key={a.name} className="team-card">
              <div className="team-top">
                <span className="team-icon" aria-hidden="true">{a.icon}</span>
                <b>{a.name}</b>
                <span className={`team-brain team-${a.brain}`}>{BRAIN[a.brain]}</span>
              </div>
              <p>{a.job}</p>
              <dl>
                <dt>Reads</dt><dd>{a.reads}</dd>
                <dt>Asks you</dt><dd>{a.asks}</dd>
              </dl>
              {a.helper ? <span className="team-use">{mine.length ? `${mine.length} runs this month · $${cost.toFixed(2)}` : "No runs this month"}</span> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
