/**
 * The days ahead, for the Coming up card on Today: Tom's calendar, the owner meetings on the desk (with a get-ready
 * item the day before), next steps that fall due, and tasks he planned for a day. Pure, so the tests can run it.
 * Days are Perth days, YYYY-MM-DD.
 */
export type AgendaItem = {
  day: string; time?: string; kind: "calendar" | "meeting" | "prep" | "next" | "task";
  title: string; href?: string; external?: boolean; deal?: string;
  dealHref?: string; // a calendar event that is a desk meeting: the deal it's about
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

export type DeskMeeting = { id: string; name: string; day: string; href: string; time?: string | null; kind?: string | null; with?: string | null };

const KIND_WORD: Record<string, string> = { "first meet": "Meeting", pitch: "Pitch meeting", call: "Call", visit: "Visit", meeting: "Meeting" };

/**
 * The deal's meetings, one a day: the agents' list (any stage, with a time) and the desk's First meet date, which is
 * the same meeting when they share a day.
 */
export function deskMeetings(listed: DeskMeeting[], firstMeets: DeskMeeting[]): DeskMeeting[] {
  const seen = new Set(listed.map((m) => `${m.id}|${m.day}`));
  return [...listed, ...firstMeets.filter((m) => !seen.has(`${m.id}|${m.day}`))];
}

/** Meetings on the desk, each with a get-ready item the day before (or the same day, if it's today). */
export function meetingItems(meetings: DeskMeeting[], today: string): AgendaItem[] {
  return meetings.flatMap((m) => [
    { day: m.day, ...(m.time ? { time: m.time } : {}), kind: "meeting" as const,
      title: `${KIND_WORD[m.kind ?? "meeting"] ?? "Meeting"}: ${m.name}${m.with ? ` with ${m.with}` : ""}`, href: m.href, deal: m.name },
    ...(m.day > today ? [{ day: addDays(m.day, -1), kind: "prep" as const, title: `Get ready for ${m.name}: read the summary and your questions`, href: `${m.href}#documents`, deal: m.name }] : []),
  ]);
}

// Words in a deal's name that can't tell its calendar event apart from another's.
const COMMON = new Set(["the", "and", "business", "for", "sale", "with", "meeting", "call", "pty", "ltd", "perth", "wa"]);

/**
 * One line for one meeting (Tom's note, 16 Dec: KC Direct showed twice). A desk meeting that Tom's calendar also has,
 * on the same day at the same time or naming the deal, is shown once: the calendar's event, linked to the deal.
 */
export function mergeCalendar(items: AgendaItem[]): AgendaItem[] {
  const calendar = items.filter((it) => it.kind === "calendar");
  const dropped = new Set<AgendaItem>();
  for (const m of items.filter((it) => it.kind === "meeting")) {
    const words = (m.deal ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !COMMON.has(w));
    const twin = calendar.find((c) => c.day === m.day && !c.deal && ((m.time && c.time === m.time)
      || words.some((w) => new RegExp(`\\b${w}\\b`, "i").test(c.title))));
    if (!twin) continue;
    twin.deal = m.deal;
    twin.dealHref = m.href;
    dropped.add(m);
  }
  return items.filter((it) => !dropped.has(it));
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
