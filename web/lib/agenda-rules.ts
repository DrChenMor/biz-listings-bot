/**
 * The days ahead, for the Coming up card on Today: Tom's calendar, the owner meetings on the desk (with a get-ready
 * item the day before), next steps that fall due, and tasks he planned for a day. Pure, so the tests can run it.
 * Days are Perth days, YYYY-MM-DD.
 */
export type AgendaItem = {
  day: string; time?: string; kind: "calendar" | "meeting" | "prep" | "next" | "task";
  title: string; href?: string; external?: boolean; deal?: string;
};

export type AgendaDay = { day: string; label: string; items: AgendaItem[] };

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dayLabel(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  const d = new Date(`${day}T12:00:00Z`);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-AU", { ...o, timeZone: "UTC" });
  return `${part({ weekday: "short" })} ${d.getUTCDate()} ${part({ month: "short" })}`;
}

/** Meetings on the desk, each with a get-ready item the day before (or the same day, if it's today). */
export function meetingItems(meetings: { id: string; name: string; day: string; href: string }[], today: string): AgendaItem[] {
  return meetings.flatMap((m) => [
    { day: m.day, kind: "meeting" as const, title: `Meeting: ${m.name}`, href: m.href, deal: m.name },
    ...(m.day > today ? [{ day: addDays(m.day, -1), kind: "prep" as const, title: `Get ready for ${m.name}: read the summary and your questions`, href: `${m.href}#documents`, deal: m.name }] : []),
  ]);
}

/** The next `n` days from today, each with its items in time order. Anything overdue shows under Today. */
export function groupAgenda(items: AgendaItem[], today: string, n = 7): AgendaDay[] {
  const days = Array.from({ length: n }, (_, i) => addDays(today, i));
  const last = days[days.length - 1];
  const order = { calendar: 0, meeting: 0, prep: 1, task: 2, next: 3 };
  return days.map((day) => ({
    day, label: dayLabel(day, today),
    items: items
      .filter((it) => (day === today ? it.day <= today && (it.kind !== "calendar" || it.day === today) : it.day === day) && it.day <= last)
      .sort((a, b) => (a.time ?? "99").localeCompare(b.time ?? "99") || order[a.kind] - order[b.kind]),
  }));
}
