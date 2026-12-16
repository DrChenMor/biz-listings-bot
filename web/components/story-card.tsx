import Link from "next/link";
import { link } from "@/lib/db";
import { storyFeedback } from "@/lib/brain-actions";
import { iconFor, STATE_WORDS, Story } from "@/lib/stories";
import { ago } from "@/lib/todo-meta";

/**
 * One story: its title and where it stands, a rail of the agents that worked on it (one dot each, coloured by how the
 * step ended), and the last step in words. Open it for every step, with who did it and when.
 */
export function StoryCard({ story, now, name, compact = false }: { story: Story; now: number; name?: string; compact?: boolean }) {
  const last = story.steps.at(-1)!;
  if (compact) return <StoryRow story={story} now={now} name={name} />;
  return (
    <details className={`story s-${story.state}${compact ? " compact" : ""}`}>
      <summary>
        <span className="story-top">
          <span className="story-title"><span className="story-kind">{KIND_ICON[story.kind] ?? "•"} {story.kind}</span>{story.title}</span>
          <span className={`story-state ${story.state}`}>{STATE_WORDS[story.state]}</span>
        </span>
        {name ? <Link className="story-deal" href={link(story.businessId)}>{name}</Link> : null}
        {story.key.startsWith("mail:") ? <Link className="story-mail" href={`/mail/${story.key.slice(5)}`}>Open the email</Link> : null}
        <span className="story-rail" aria-label={`${story.steps.length} step${story.steps.length === 1 ? "" : "s"}`}>
          {story.steps.map((s, i) => (
            <span key={i} className={`story-dot ${s.state}`} title={`${s.agent}: ${s.text}`}>{iconFor(s)}</span>
          ))}
        </span>
        <span className="story-last"><b>{last.agent}{last.person ? "" : ":"}</b> {last.text.length > 150 ? `${last.text.slice(0, 150)}…` : last.text}
          <span className="story-when"> · {ago(last.at, now)}</span></span>
      </summary>
      <ol className="story-steps">
        {story.steps.map((s, i) => (
          <li key={i} className={s.state}>
            <span className="story-icon" aria-hidden="true">{iconFor(s)}</span>
            <span><b>{s.agent}</b> {s.text}<span className="story-when"> · {ago(s.at, now)}</span></span>
          </li>
        ))}
      </ol>
      <StoryFeedback story={story} />
    </details>
  );
}

/**
 * The short form, for the agents panel: one line with where it started, the title, the deal and where it stands.
 * The arrow opens the agents' rail, every step and the Right / Not right buttons.
 */
function StoryRow({ story, now, name }: { story: Story; now: number; name?: string }) {
  const last = story.steps.at(-1)!;
  return (
    <details className={`story compact s-${story.state}`}>
      <summary>
        <span className="sr-icon" aria-hidden="true">{KIND_ICON[story.kind] ?? "•"}</span>
        <span className="sr-main">
          <span className="sr-title">{story.title}</span>
          <span className="sr-sub">{name ? `${name} · ` : ""}{ago(last.at, now)}</span>
        </span>
        <span className={`story-state ${story.state}`}>{STATE_WORDS[story.state]}</span>
        <span className="sr-arrow" aria-hidden="true">›</span>
      </summary>
      <div className="sr-body">
        {name ? <Link className="story-deal" href={link(story.businessId)}>Open {name}</Link> : null}
        {story.key.startsWith("mail:") ? <Link className="story-mail" href={`/mail/${story.key.slice(5)}`}>Open the email</Link> : null}
        <span className="story-rail" aria-label={`${story.steps.length} step${story.steps.length === 1 ? "" : "s"}`}>
          {story.steps.map((s, i) => (
            <span key={i} className={`story-dot ${s.state}`} title={`${s.agent}: ${s.text}`}>{iconFor(s)}</span>
          ))}
        </span>
        <ol className="story-steps">
          {story.steps.map((s, i) => (
            <li key={i} className={s.state}>
              <span className="story-icon" aria-hidden="true">{iconFor(s)}</span>
              <span><b>{s.agent}</b> {s.text}<span className="story-when"> · {ago(s.at, now)}</span></span>
            </li>
          ))}
        </ol>
        <StoryFeedback story={story} />
      </div>
    </details>
  );
}

/** Where the story started, at a glance. */
const KIND_ICON: Record<string, string> = { Email: "✉️", "Your task": "📝", Enquiry: "📨", Documents: "📄" };

/** The agents' stories on one deal, for the deal page. */
export function StoryList({ stories, now, empty }: { stories: Story[]; now: number; empty?: string }) {
  if (!stories.length) return empty ? <p className="muted">{empty}</p> : null;
  return <div className="stories">{stories.map((s) => <StoryCard key={s.key} story={s} now={now} />)}</div>;
}

/** Was it right? Tom's answer is a lesson for the agent that did the last step. */
function StoryFeedback({ story }: { story: Story }) {
  const last = [...story.steps].reverse().find((s) => !s.person);
  const worker = last?.agent ?? "all";
  const fields = (
    <>
      <input type="hidden" name="business" value={story.businessId} />
      <input type="hidden" name="agent" value={worker} />
      <input type="hidden" name="story" value={story.key.split("|")[1] ?? ""} />
      <input type="hidden" name="question" value={`${story.title}: ${last?.text ?? ""}`.slice(0, 300)} />
    </>
  );
  return (
    <div className="story-feedback">
      <form action={storyFeedback}>{fields}<input type="hidden" name="answer" value="yes" />
        <button type="submit" className="btn small" title="Tell the agents this was right">👍 Right</button></form>
      <form action={storyFeedback} className="story-why">{fields}<input type="hidden" name="answer" value="no" />
        <input className="input small" name="why" placeholder="Not right? Say why, the agents learn from it" aria-label="What wasn't right" />
        <button type="submit" className="btn small">Not right</button></form>
    </div>
  );
}
