/**
 * The Dashboard's hello: good morning/afternoon/evening in Perth time, what's waiting, and a line for the day.
 */
const LINES = [
  "Every good deal starts with one email.",
  "The right business is out there. Let's find it.",
  "Small steps, every day. That's how empires get built.",
  "Read the numbers, meet the owner, trust your gut.",
  "The agents did the legwork. You make the calls.",
  "Patience is a deal-maker's superpower.",
  "One good yes is worth a hundred maybes.",
];

export function Hello({ user, tasks, fresh }: { user: string; tasks: number; fresh: number }) {
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-AU", { hour: "numeric", hourCycle: "h23", timeZone: "Australia/Perth" }).format(now));
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const day = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "Australia/Perth" }).format(now);
  const dayNumber = Math.floor(now.getTime() / 864e5);
  const waiting = [
    tasks ? `${tasks} ${tasks === 1 ? "thing needs" : "things need"} you` : null,
    fresh ? `${fresh} new ${fresh === 1 ? "business" : "businesses"} to look at` : null,
  ].filter(Boolean);
  return (
    <header className="hello">
      <span className="hello-sun" aria-hidden="true" />
      <p className="hello-day">{day}</p>
      <h1>{part}, {user} <span className="wave" aria-hidden="true">👋</span></h1>
      <p className="hello-sub">
        {waiting.length ? <>Today {waiting.join(" and ")}.</> : <>All clear. Nothing needs you right now.</>}{" "}
        <span className="hello-line">{LINES[dayNumber % LINES.length]}</span>
      </p>
    </header>
  );
}
