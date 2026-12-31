/**
 * The times "Let's meet" offers the owner: three hours on three different days when Tom's calendar is free. Tom asked if
 * the desk looks at his calendar when he presses Meet (31 Dec 2026): it didn't, the email only asked for times. Pure.
 */
import { addDays } from "./agenda-rules.ts";
import { weekday } from "./schedule.ts";

/** A time with no end is an hour long. No start: the whole day. */
export type Busy = { day: string; start?: string; end?: string };
export type Slot = { day: string; hour: number };

const HOURS = [[10, 14, 11, 15, 13], [14, 10, 15, 11, 13]]; // a morning, an afternoon, a morning: a real choice
const AHEAD = 2, LOOK = 14, WANTED = 3;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Public holidays in Western Australia. */
export function holidays(year: number): Set<string> {
  const iso = (m: number, d: number) => new Date(Date.UTC(year, m - 1, d, 12)).toISOString().slice(0, 10);
  const monday = (m: number, d: number) => { let at = iso(m, d); while (weekday(at) !== 0) at = addDays(at, 1); return at; };
  // Easter Sunday (the Gregorian rule).
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const easter = iso(Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
  const out = new Set([monday(3, 1), addDays(easter, -2), addDays(easter, 1), monday(6, 1), monday(9, 24)]);
  // One that falls on a weekend is also off on the next working day.
  for (const day of [iso(1, 1), iso(1, 26), iso(4, 25), iso(12, 25), iso(12, 26)]) {
    let at = day;
    out.add(at);
    while (weekday(at) > 4 || (at !== day && out.has(at))) at = addDays(at, 1);
    out.add(at);
  }
  return out;
}

/** Three free hours, from two days ahead: half an hour clear on both sides, never a weekend, a holiday or a day he's away. */
export function freeSlots(p: { today: string; busy: Busy[]; away: { from: string; until: string }[]; offered?: string[] }): Slot[] {
  const out: Slot[] = [];
  for (let i = AHEAD; i <= LOOK && out.length < WANTED; i++) {
    const day = addDays(p.today, i);
    if (weekday(day) > 4 || holidays(Number(day.slice(0, 4))).has(day) || p.away.some((a) => day >= a.from && day <= a.until)) continue;
    const that = p.busy.filter((b) => b.day === day);
    if (that.some((b) => !b.start)) continue;
    const hour = HOURS[out.length % 2].find((h) => !that.some((b) => {
      const from = mins(b.start!), to = b.end && b.end > b.start! ? mins(b.end) : from + 60;
      return from < h * 60 + 90 && to > h * 60 - 30;
    }) && !(p.offered ?? []).some((body) => body.includes(slotWords({ day, hour: h }))));
    if (hour !== undefined) out.push({ day, hour });
  }
  return out;
}

/** "Monday 5 January at 10am" */
export function slotWords(s: Slot): string {
  const day = new Date(`${s.day}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).replace(",", "");
  return `${day} at ${s.hour > 12 ? s.hour - 12 : s.hour}${s.hour >= 12 ? "pm" : "am"}`;
}

/** The email's own words: the free times, or a question for theirs when the calendar can't be read or is full. */
export function timesText(slots: Slot[]): string {
  if (slots.length < 2) return "Could you let me know a few days and times that suit them over the next week or two? I'll make it work.";
  return `Would one of these suit them?\n${slots.map((s) => `- ${slotWords(s)}`).join("\n")}\n\nIf not, send me a few times that do and I'll make it work.`;
}

/** The email offers a day that has come or gone: it waited too long to go as it is. */
export function staleTimes(body: string, today: string): boolean {
  for (const m of body.matchAll(/^- (?:Mon|Tues|Wednes|Thurs|Fri)day (\d{1,2}) ([A-Z][a-z]+) at \d{1,2}[ap]m/gm)) {
    const year = Number(today.slice(0, 4));
    const read = (y: number) => new Date(Date.parse(`${m[1]} ${m[2]} ${y} 12:00 UTC`)).toISOString().slice(0, 10);
    const day = read(year) < addDays(today, -180) ? read(year + 1) : read(year);
    if (day <= today) return true;
  }
  return false;
}
