import { X } from "lucide-react";
import Link from "next/link";
import { deskAgenda } from "@/lib/agenda-load";
import { DEALS_INBOX, today } from "@/lib/db";
import { calendarEvents, grantedScopes } from "@/lib/google";
import { addDays, groupAgenda, mergeCalendar, type AgendaItem } from "@/lib/agenda-rules";

const ICON: Record<AgendaItem["kind"], string> = { calendar: "🗓️", meeting: "🤝", prep: "📖", next: "➡️", task: "📝" };
const DAYS = 7;

/** The calendar pill above the Agents pill, on every page: the next seven days, day by day, in a panel on the right. */
export async function ComingUp() {
  const day = today();
  const last = addDays(day, DAYS);
  const [entries, scopes] = await Promise.all([deskAgenda(), grantedScopes()]);
  const items: AgendaItem[] = entries.filter((e) => e.day! >= day && e.day! < last && e.kind !== "google" && e.kind !== "back").map((e) => ({
    day: e.day!, time: e.time, kind: e.kind as AgendaItem["kind"], title: e.kind === "meeting" || e.kind === "prep" ? e.title : `${e.deal!.name}: ${e.title}`, href: e.href, deal: e.deal!.name,
  }));
  let calendar: "on" | "off" | "broken" | "api_off" = scopes.includes("calendar") ? "on" : "off";
  if (calendar === "on") {
    try {
      items.push(...(await calendarEvents(day, DAYS)).map((e) => ({ day: e.day, time: e.time, kind: "calendar" as const, title: e.title, href: e.link, external: true })));
    } catch (e) { calendar = /has not been used|is disabled|SERVICE_DISABLED/i.test(String(e)) ? "api_off" : "broken"; }
  }
  const days = groupAgenda(mergeCalendar(items), day, DAYS);
  const todayCount = days[0].items.length;
  const meetingsToday = days[0].items.filter((it) => it.kind === "meeting").length;
  return (
    <details className="calnow noprint">
      <summary>
        <span className="an-pill">
          <span aria-hidden="true">🗓️</span>
          Calendar · {todayCount ? `${todayCount} today` : "nothing today"}{meetingsToday ? ` · ${meetingsToday} meeting${meetingsToday > 1 ? "s" : ""}` : ""}
        </span>
        <span className="an-close" role="img" aria-label="Close"><X aria-hidden="true" /></span>
      </summary>
      <aside className="an-panel" aria-label="The next seven days">
        <header className="an-top">
          <h2>Coming up</h2>
          <p>The next {DAYS} days: your calendar, owner meetings, next steps and the tasks you planned.</p>
        </header>
        <Link className="qbtn" href="/#calendar">Open the full calendar</Link>
        <a className="qbtn" href={`https://calendar.google.com/calendar/r/week?authuser=${encodeURIComponent(DEALS_INBOX)}`} target="_blank" rel="noreferrer">Open Google Calendar</a>
        {calendar === "off" ? <p className="lsub">Your Google Calendar isn&apos;t connected, so only the desk&apos;s dates show. <Link href="/sources">Connect it</Link>.</p> : null}
        {calendar === "api_off" ? <p className="note warn">The Google Calendar API is turned off in the desk&apos;s Google Cloud project, so your calendar can&apos;t show yet.</p> : null}
        {calendar === "broken" ? <p className="lsub">Your calendar couldn&apos;t be read just now; the desk&apos;s dates are below.</p> : null}
        <div className="cu-days">
          {days.map((d) => (
            <div key={d.day} className={`cu-day${d.items.length ? "" : " empty"}${d.label === "Today" ? " today" : ""}`}>
              <h3>{d.label}</h3>
              {d.items.length ? (
                <ul>
                  {d.items.map((it, i) => (
                    <li key={i} className={`cu-${it.kind}`}>
                      <span aria-hidden="true">{ICON[it.kind]}</span>
                      <span>{it.time ? <b>{it.time} </b> : null}
                        {it.href ? it.external ? <a href={it.href} target="_blank" rel="noreferrer">{it.title}</a> : <Link href={it.href}>{it.title}</Link> : it.title}
                        {it.dealHref ? <> · <Link href={it.dealHref}>{it.deal}</Link></> : null}</span>
                    </li>
                  ))}
                </ul>
              ) : <span className="lsub">Nothing planned</span>}
            </div>
          ))}
        </div>
      </aside>
    </details>
  );
}
