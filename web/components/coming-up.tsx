import Link from "next/link";
import { db, DEALS_INBOX, link, nameOf, today } from "@/lib/db";
import { calendarEvents, grantedScopes } from "@/lib/google";
import { deskMeetings, groupAgenda, meetingItems, mergeCalendar, type AgendaItem } from "@/lib/agenda-rules";

const ICON: Record<AgendaItem["kind"], string> = { calendar: "🗓️", meeting: "🤝", prep: "📖", next: "➡️", task: "📝" };
const DAYS = 7;

/** The calendar pill above the Agents pill, on every page: the next seven days, day by day, in a panel on the right. */
export async function ComingUp() {
  const day = today();
  const [{ data: tracked }, { data: planned }, { data: listedRow }, scopes] = await Promise.all([
    db().from("tracking").select("business_id, display_name, meeting_on, next_step, next_due, stage, archived_at, businesses(name)").is("archived_at", null),
    db().from("actions").select("id, business_id, title, payload").eq("status", "open").not("payload->>due_on", "is", null),
    db().from("settings").select("value").eq("key", "meetings").maybeSingle(),
    grantedScopes(),
  ]);
  const rows = (tracked ?? []) as unknown as { business_id: string; display_name: string | null; meeting_on: string | null; next_step: string | null;
    next_due: string | null; stage: string; businesses: { name: string } }[];
  const name = new Map(rows.map((r) => [r.business_id, nameOf(r.businesses, r)]));
  const stageOf = new Map(rows.map((r) => [r.business_id, r.stage]));
  let listed: { business_id: string; day: string; time?: string | null; kind?: string | null; with?: string | null }[] = [];
  try { listed = JSON.parse(listedRow?.value ?? "[]"); } catch { listed = []; }
  const last = new Date(Date.parse(`${day}T12:00:00Z`) + DAYS * 86_400_000).toISOString().slice(0, 10);
  const items: AgendaItem[] = [
    ...meetingItems(deskMeetings(
      listed.filter((m) => name.has(m.business_id) && stageOf.get(m.business_id) !== "Passed" && m.day >= day && m.day < last)
        .map((m) => ({ id: m.business_id, name: name.get(m.business_id)!, day: m.day, time: m.time, kind: m.kind, with: m.with, href: link(m.business_id) })),
      rows.filter((r) => r.meeting_on && r.meeting_on >= day && r.meeting_on < last && r.stage !== "Passed")
        .map((r) => ({ id: r.business_id, name: name.get(r.business_id)!, day: r.meeting_on!, href: link(r.business_id) }))), day),
    ...rows.filter((r) => r.next_step && r.next_due && r.next_due < last && r.stage !== "Passed")
      .map((r) => ({ day: r.next_due!, kind: "next" as const, title: `${name.get(r.business_id)}: ${r.next_step}`, href: link(r.business_id), deal: name.get(r.business_id) })),
    ...(planned ?? []).filter((a) => name.has(a.business_id)).map((a) => ({
      day: String((a.payload as { due_on?: string }).due_on), kind: "task" as const, title: `${name.get(a.business_id)}: ${a.title}`,
      href: `${link(a.business_id)}#actions`, deal: name.get(a.business_id),
    })),
  ];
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
        <span className="an-close">Close ✕</span>
      </summary>
      <aside className="an-panel" aria-label="The next seven days">
        <header className="an-top">
          <h2>Coming up</h2>
          <p>The next {DAYS} days: your calendar, owner meetings, next steps and the tasks you planned.</p>
        </header>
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
