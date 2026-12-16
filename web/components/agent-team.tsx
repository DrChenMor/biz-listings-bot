import { db } from "@/lib/db";
import { ago } from "@/lib/todo-meta";

/** The agents, each with one small job. They talk through the database and ask Tom when they're not sure. */
export const TEAM: { name: string; icon: string; job: string; brain: "cheap" | "strong" | "deep" | "none"; reads: string; asks: string; helper?: string;
  when: string; logs?: string }[] = [
  { name: "Mail sorter", when: "In the cloud, every 30 minutes",  icon: "📬", helper: "Mail sorter", brain: "cheap",
    job: "Checks each broker email is about the deal it was filed under. One broker writes about many listings, so it moves an email to the right deal or sets it aside.",
    reads: "The subject and the start of the email, and the names of your deals. No AI when the email names the deal.",
    asks: "When it can't tell which business an email is about." },
  { name: "Reply reader", when: "In the cloud, every 30 minutes",  icon: "👀", helper: "Reply reader", brain: "cheap",
    job: "Reads each broker reply: did they send an NDA, documents, a link or a question?",
    reads: "The new email only.", asks: "Never: it hands what it found to the others." },
  { name: "Reply writer", when: "In the cloud, every 30 minutes",  icon: "✍️", helper: "Reply writer", brain: "strong",
    job: "Writes the next email in your words, starting from your templates.",
    reads: "The deal's story, your templates, your style and what you changed in its earlier drafts.",
    asks: "Every email waits for your yes. Your edits teach it." },
  { name: "NDA checker", when: "When a broker sends an NDA", logs: "NDA signer",  icon: "🖊️", helper: "NDA check", brain: "strong",
    job: "Reads an NDA and signs only a plain one.",
    reads: "The NDA.", asks: "When the NDA has anything unusual: you sign those." },
  { name: "Link fetcher", when: "In the cloud, every 30 minutes", logs: "Document reader",  icon: "🔗", brain: "none",
    job: "Saves the files from a broker's links into the deal's Drive folder. A FlipHTML5 flipbook is saved as a PDF.",
    reads: "The links in the email.", asks: "When a link needs a sign-in or won't download." },
  { name: "Document reader", when: "In the cloud, within 30 minutes of new files",  icon: "📄", helper: "Document reader", brain: "strong",
    job: "Reads the IM, P&Ls and lease in the Drive folder and writes the summary.",
    reads: "The files (big picture PDFs are shrunk first, to keep the cost down).", asks: "When the files can't be read." },
  { name: "Deal analyst", when: "After the document reader",  icon: "🧠", helper: "Deal analyst", brain: "strong",
    job: "Says what it thinks of the deal: meet the owner, ask for more, build the bundle or pass.",
    reads: "The summary, the deal's story and your past decisions.", asks: "Always: the decision is yours, and the email for it is ready the moment you choose." },
  { name: "After-meeting agent", when: "When you add meeting notes",  icon: "🤝", helper: "Meeting analyst", brain: "deep",
    job: "Turns your meeting notes or transcript into a debrief and fills what it can of the Deal Analysis, with sources.",
    reads: "Your notes, the seller's answers in the emails and the document summary.",
    asks: "For your notes after a meeting. Nothing goes into the worksheet until you press the button." },
  { name: "Deal tracker", when: "In the cloud, every 30 minutes", logs: "Tracker",  icon: "🧭", helper: "Deal tracker", brain: "cheap",
    job: "Keeps each deal's \"where we stand\" up to date and closes tasks that are no longer needed.",
    reads: "Only deals that changed since it last looked.", asks: "Never: it tidies, and writes down why." },
  { name: "Follow-ups", when: "In the cloud, every 30 minutes",  icon: "⏰", brain: "none",
    job: "Follows up a broker who hasn't answered: 5, 12 and 20 days after the approach, as a new enquiry on the listing's site. Each one updates the deal's date and note.",
    reads: "The dates of the approach, the last follow-up and the last reply.", asks: "After the last follow-up with no answer: call them, or pass? Sites it can't use stay on your list." },
  { name: "Sent check", icon: "🔎", brain: "none", when: "In the cloud, every 30 minutes",
    job: "Reads the copy a site emails of each enquiry the Sender sent (Bsale does) and checks it asked about the right listing.",
    reads: "The site's copy of the enquiry.", asks: "When an enquiry went out with another listing's text: whether to send the broker a correction." },
  { name: "Sender", icon: "📨", brain: "none", when: "On the Mac, every 30 minutes from 8am to 8pm",
    job: "Fills in the enquiry form on the listing's site for first enquiries and follow-ups: 2 at a time, each to a different site, with a pause between, so no site sees a burst. Each one in a clean browser, and it reads the form back before pressing send: if the site changed what it typed, it doesn't send.",
    reads: "The queue of enquiries the Starter and Follow-ups made, and your buyer details.",
    asks: "When a site shows a security check or a form it can't finish: you do that one, it never solves a security check." },
  { name: "Inbox agent", when: "Every 5 minutes, and its notes every 30",  icon: "📥", helper: "Inbox agent", brain: "strong",
    job: "Your inbox secretary. For each broker email it decides whether you need to see it and tells you in a line, in your style. It saves the documents into the deal's Drive folder (making the folder if needed) and hands them to the document reader. In Gmail it labels each email under its deal and moves the ones the agents have covered out of your inbox (after you reconnect Google on Sources).",
    reads: "The email, what the reply reader found, what already waits on you, your style guide, your rules and your latest Right / Not right. An email you put back in your inbox counts as Not right.",
    asks: "When only you can answer: it keeps the email in your inbox, labelled Deal desk/Needs you, with a task." },
  { name: "Starter", when: "In the cloud, every 30 minutes",  icon: "🚀", brain: "none",
    job: "When you mark a business Interested, sends the first enquiry on the listing's site.",
    reads: "Your marks, and whether you're already in touch or have the business on the desk under another listing.",
    asks: "When it can't use the site, or it's a business you set aside before." },
  { name: "Task router", when: "Within 30 minutes of a task you type",  icon: "🔀", helper: "Task router", brain: "cheap",
    job: "Reads each task you type on a deal and hands it to the agent that can do it: an email, reading the documents again, a follow-up, a first enquiry, or a meeting date.",
    reads: "Your task and where the deal stands.", asks: "Emails wait for your yes. What the agents can't do (a call, a decision) stays with you, saying why." },
  { name: "Coach", when: "Once a week",  icon: "🎓", helper: "Coach", brain: "strong",
    job: "Once a week, reads your answers and suggests rules for the team.",
    reads: "Your yes, no and changes, and your \"not needed\" reasons.", asks: "Always: a rule counts only once you say yes on Lessons." },
];

const BRAIN = { cheap: "Cheap AI", strong: "Strong AI", deep: "Strong AI, thinks harder", none: "No AI" };

export async function AgentTeam() {
  const since = new Date();
  since.setUTCDate(1);
  since.setUTCHours(0, 0, 0, 0);
  const [{ data: runs }, { count: lessons }, { data: steps }, { data: answers }] = await Promise.all([
    db().from("ai_runs").select("helper, cost_usd").gte("at", since.toISOString()).eq("status", "ok").limit(5000),
    db().from("agent_lessons").select("id", { count: "exact", head: true }),
    db().from("activity").select("agent, text, at").not("agent", "is", null).order("at", { ascending: false }).limit(600),
    db().from("agent_lessons").select("kind, answer").limit(5000),
  ]);
  const now = Date.now();
  const lastStep = (name: string) => (steps ?? []).find((s) => s.agent === name);
  const said = (names: (string | undefined)[], answer: string) => (answers ?? []).filter((l) => names.includes(l.kind) && l.answer === answer).length;
  const used = (helper?: string) => (runs ?? []).filter((r) => r.helper === helper);
  const total = (runs ?? []).reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0);
  return (
    <section className="team">
      <h2>The agent team</h2>
      <p className="lsub">
        Small agents with one job each. They pass work to each other through the desk and ask you when they aren&apos;t sure.
        Every step they take shows as a card on the deal, in the Agents panel and on the Log. Press Right or Not right on any card
        and the agent learns from it: {lessons ?? 0} answers so far, with your &quot;not needed&quot; notes. AI this month: ${total.toFixed(2)}.
      </p>
      <ul className="team-grid">
        {TEAM.map((a) => {
          const mine = used(a.helper);
          const did = lastStep(a.logs ?? a.name);
          const names = [a.name, a.helper, a.logs];
          const right = said(names, "yes"), wrong = said(names, "no");
          const cost = mine.reduce((sum, r) => sum + Number(r.cost_usd ?? 0), 0);
          return (
            <li key={a.name} className="team-card">
              <div className="team-top">
                <span className="team-icon" aria-hidden="true">{a.icon}</span>
                <b>{a.name}</b>
                <span className={`team-brain team-${a.brain}`}>{BRAIN[a.brain]}</span>
              </div>
              <p className="team-when">🕒 {a.when}</p>
              <p>{a.job}</p>
              {did ? <p className="team-did"><b>Last:</b> {did.text.length > 120 ? `${did.text.slice(0, 120)}…` : did.text} <span>· {ago(did.at, now)}</span></p> : null}
              <dl>
                <dt>Reads</dt><dd>{a.reads}</dd>
                <dt>Asks you</dt><dd>{a.asks}</dd>
              </dl>
              {a.helper || right || wrong ? <span className="team-use">{a.helper ? (mine.length ? `${mine.length} runs this month · $${cost.toFixed(2)}` : "No runs this month") : ""}
                {right || wrong ? `${a.helper ? " · " : ""}you said right ${right}, not right ${wrong}` : ""}</span> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
