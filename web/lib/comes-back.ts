/**
 * The day an email says things pick up again: "I'll revisit this in the week starting 28/12/2026", "the owner is away
 * until the end of January". By rule, not AI, and only for wording that is clearly a date to come back on, so a wrong
 * date is never invented. Days are Perth days, YYYY-MM-DD. Pure, so the tests can run it.
 */
import { addDays } from "./agenda-rules.ts";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const FURTHEST_DAYS = 120;

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
/** 0 for Monday to 6 for Sunday. */
const weekday = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
const mondayOnOrAfter = (day: string) => addDays(day, (7 - weekday(day)) % 7);

/** Only what this person wrote: no quoted earlier email, no forwarded one. */
export function ownWords(body: string): string {
  return body.replace(/\r/g, "").split(/\n\s*On [\s\S]{5,200}?wrote:|\n-{3,} ?(?:Forwarded|Original) message|\nFrom: /i)[0]
    .split("\n").filter((l) => !l.startsWith(">")).join(" ").replace(/\s+/g, " ").slice(0, 1500);
}

export function comesBack(body: string, writtenOn: string): string | null {
  const text = ownWords(body).toLowerCase();
  const year = Number(writtenOn.slice(0, 4));
  const ahead = (day: string | null) => (day && day > writtenOn && day <= addDays(writtenOn, FURTHEST_DAYS) ? day : null);
  /** The next time that day of the year comes round. */
  const next = (m: number, d: number) => (iso(year, m, d) > writtenOn ? iso(year, m, d) : iso(year + 1, m, d));

  const date = /\b(?:week (?:starting|of|beginning|commencing)|until|till|after|from|back on)\s+(?:the\s+)?(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/.exec(text);
  if (date && Number(date[2]) <= 12 && Number(date[1]) <= 31) return ahead(iso(Number(date[3]), Number(date[2]), Number(date[1])));

  const part = new RegExp(`\\b(end of|late|early|start of|beginning of|mid|middle of)[- ](${MONTHS.join("|")})\\b`).exec(text);
  if (part) return ahead(next(MONTHS.indexOf(part[2]) + 1, /end|late/.test(part[1]) ? 25 : /mid/.test(part[1]) ? 15 : 4));

  if (/\bweek after christmas\b|\b(?:after|until after) christmas\b/.test(text)) return ahead(mondayOnOrAfter(next(12, 26)));
  if (/\bafter (?:the )?(?:new year|holidays|holiday period|break)\b|\bin the new year\b/.test(text)) return ahead(mondayOnOrAfter(next(1, 2)));

  // "I'm away this week, so early the following week". Said on a weekend, "this week" is the one about to start.
  if (/\b(?:the|early) following week\b/.test(text)) {
    const monday = addDays(writtenOn, -weekday(writtenOn));
    return ahead(addDays(monday, weekday(writtenOn) >= 5 ? 14 : 7));
  }
  return null;
}
