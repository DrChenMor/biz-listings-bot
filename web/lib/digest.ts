/**
 * Tom's morning email: a short, readable page of what's new since yesterday and what to do today. A few items per
 * section, only the sections that have something, and one line about what the desk got done, read from the log.
 * No AI: the encouraging line is picked from what actually happened, worded a little differently each day.
 */
import { db, money, nameOf, today } from "./db";
import { spendingAlert } from "./budget";
import { headline, type Waiting } from "./waiting";
import { waitingFor } from "./waiting-load";
import { followUpsDue } from "./followups";
import { fits, WatchRule, Watchable } from "./watch";

const MAX = 5;

type Item = { title: string; detail: string; href: string; action?: { label: string; href: string } };
type Section = { title: string; note?: string; items: Item[]; more?: { label: string; href: string } };

export type Digest = { subject: string; html: string; text: string; send: boolean };

/** Maia's morning note (bizbot/broker/morning.py): her opening, the day's counts, and on Mondays the Not right list. */
export type MorningNote = {
  day: string; back?: boolean;
  opening: { quote: string; by: string; line: string };
  tom: { tasks: number; emails: number; moved: string[] };
  agents: { replies: number; enquiries: number; read: number };
  needs: { tasks: number; emails: number; deals: { id: string; name: string; tasks: number }[] };
  learnt: { not_right: number; rules: number };
  review: { agent: string; what: string; why: string; deal: string | null; business_id: string | null }[] | null;
};

const perthDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });

async function setting<T>(key: string): Promise<T | null> {
  const { data } = await db().from("settings").select("value").eq("key", key).maybeSingle();
  try { return data?.value ? JSON.parse(String(data.value)) as T : null; } catch { return null; }
}

/** Tom away today (Perth): the morning email waits until he's back, and the first one covers the time away. */
export async function tomAway(): Promise<{ until: string } | null> {
  const day = perthDay();
  const spells = (await setting<{ who: string; from: string; until: string }[]>("away")) ?? [];
  return (Array.isArray(spells) ? spells : []).find((s) => s.who === "Tom" && s.from <= day && day <= s.until) ?? null;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dayOfYear = () => Math.floor((Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 0)) / 864e5);
const pick = <T,>(options: T[]) => options[dayOfYear() % options.length];

/** One line about yesterday, from the log: what moved, who was followed up, what was filed. */
export function encouragement(stats: { moved: string[]; emailed: number; filed: number; named: number; due: number }): string {
  const parts: string[] = [];
  if (stats.emailed) parts.push(pick([`you followed up ${plural(stats.emailed, "seller")}`, `${plural(stats.emailed, "follow-up email")} went out`]));
  if (stats.moved.length) parts.push(`${plural(stats.moved.length, "business", "businesses")} moved forward${stats.moved.length <= 2 ? ` (${stats.moved.join(", ")})` : ""}`);
  if (stats.filed) parts.push(`${plural(stats.filed, "document")} filed`);
  if (stats.named) parts.push(`${plural(stats.named, "business", "businesses")} got ${stats.named === 1 ? "its" : "their"} real name`);
  if (parts.length) {
    const said = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
    return pick([
      `Yesterday ${said}. That's how deals keep moving.`,
      `Nice work yesterday: ${said}.`,
      `Good momentum: yesterday ${said}.`,
    ]);
  }
  return stats.due
    ? pick([
      `A quiet day yesterday. A couple of the follow-ups below would keep things warm.`,
      `Nothing moved yesterday, and that's fine. Today, ${plural(Math.min(stats.due, 2), "quick follow-up")} would keep sellers warm.`,
    ])
    : `All caught up. Here's what's new.`;
}

export async function buildDigest(site: string): Promise<Digest> {
  const [note, away] = await Promise.all([setting<MorningNote>("morning_note"), tomAway()]);
  const maia = note?.day === perthDay() && note.opening ? note : null;
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const page = (id: string) => `${site}/b/${encodeURIComponent(id)}`;
  const [due, mailRes, ruleRes, newRes, dropRes, endedRes, actRes, outRes, aiAlert, liveRes] = await Promise.all([
    followUpsDue(),
    db().from("mail").select("business_id, sender, subject, body, sent_at, businesses(name)").eq("incoming", true).gte("saved_at", since).order("sent_at", { ascending: false }).limit(20),
    db().from("watch_rules").select("id, name, filters"),
    db().from("find_list").select("id, kind, status, perth, route, types, site, suburb, price, price_text, turnover, profit, phone, search_text, display_name, name, archived_at")
      .gte("first_seen", since).eq("on_sheet", true).is("same_as", null).neq("status", "Removed").limit(400),
    db().from("find_list").select("id, name, display_name, price, previous_price, kind, status, perth, route, types, site, suburb, turnover, profit, phone, search_text, mark")
      .gte("price_dropped_at", since).limit(200),
    db().from("tracking").select("business_id, display_name, stage, archived_at, businesses!inner(name, ended_at)").is("archived_at", null).gte("businesses.ended_at", since),
    db().from("activity").select("who, text, business_id, businesses(name)").gte("at", since).limit(500),
    db().from("mail").select("business_id").eq("incoming", false).gte("sent_at", since),
    spendingAlert().catch(() => null),
    db().from("tracking").select("business_id, display_name, stage, businesses(name)").is("archived_at", null).neq("stage", "Passed"),
  ]);
  const rules = (ruleRes.data ?? []) as WatchRule[];
  const sections: Section[] = [];

  if (due.length) {
    sections.push({
      title: "Follow up today", note: "Approached and no reply. Open the business to draft the follow-up in Gmail.",
      items: due.slice(0, MAX).map((d) => ({
        title: d.name, href: `${site}${d.page}`,
        detail: d.next.kind === "archive" ? `Three follow-ups and no reply in ${d.days} days: archive it?`
          : `Follow-up ${d.next.number} due, ${d.days} days since the approach`,
        action: { label: d.next.kind === "archive" ? "Open" : "Draft it", href: `${site}${d.page}` },
      })),
      more: due.length > MAX ? { label: `${due.length - MAX} more on the Dashboard`, href: site } : undefined,
    });
  }

  // What waits for a decision on each deal (the Actions box). Follow-ups are in their own section above; plain
  // replies are in "New from sellers and brokers" below, so this keeps the rest: documents, meetings, drafts, asks.
  const live = (liveRes.data ?? []) as unknown as { business_id: string; display_name: string | null; businesses: { name: string } | null }[];
  const waiting = [...(await waitingFor(live.map((t) => t.business_id)).catch(() => new Map<string, Waiting[]>()))]
    .flatMap(([id, items]) => items.filter((w) => w.kind !== "reply").map((w) => ({ id, w })));
  if (waiting.length) {
    const named = new Map(live.map((t) => [t.business_id, nameOf(t.businesses ?? { name: t.business_id }, t)]));
    sections.push({
      title: "Waiting for you", note: "Each opens the deal's Actions box on the desk.",
      items: waiting.slice(0, MAX).map(({ id, w }) => ({ title: named.get(id) ?? id, detail: headline(w), href: `${page(id)}#actions` })),
      more: waiting.length > MAX ? { label: `${waiting.length - MAX} more on the Dashboard`, href: site } : undefined,
    });
  }

  const mail = (mailRes.data ?? []) as unknown as { business_id: string; sender: string; subject: string | null; body: string | null; businesses: { name: string } | null }[];
  if (mail.length) {
    sections.push({
      title: "New from sellers and brokers",
      items: mail.slice(0, MAX).map((m) => ({
        title: `${(m.sender ?? "").replace(/<[^>]*>/g, "").replace(/"/g, "").trim()} · ${m.businesses?.name ?? m.business_id}`,
        detail: `${m.subject ? `${m.subject}: ` : ""}${(m.body ?? "").replace(/\s+/g, " ").slice(0, 140)}${(m.body ?? "").length > 140 ? "…" : ""}`,
        href: page(m.business_id),
      })),
    });
  }

  const fresh = ((newRes.data ?? []) as unknown as (Watchable & { id: string; name: string; price_text: string | null; archived_at: string | null })[])
    .filter((b) => !b.archived_at).map((b) => ({ b, fitting: rules.filter((r) => fits(b, r.filters)).map((r) => r.name) }))
    .filter((x) => x.fitting.length);
  if (fresh.length) {
    sections.push({
      title: "New listings that fit what you look for",
      items: fresh.slice(0, MAX).map(({ b, fitting }) => ({
        title: nameOf(b, b), detail: [b.price_text, b.suburb, `★ ${fitting.join(", ")}`].filter(Boolean).join(" · "), href: page(b.id),
      })),
      more: fresh.length > MAX ? { label: `${fresh.length - MAX} more in Find`, href: `${site}/find?fresh=1` } : undefined,
    });
  }

  const drops = ((dropRes.data ?? []) as unknown as (Watchable & { id: string; name: string; previous_price: number; mark: string })[])
    .filter((b) => b.mark === "In pipeline" || b.mark === "Interested" || rules.some((r) => fits(b, r.filters)));
  if (drops.length) {
    sections.push({
      title: "Price drops",
      note: "A lower asking price often means a seller ready to talk.",
      items: drops.slice(0, MAX).map((b) => ({
        title: nameOf(b, b), detail: `Now ${money(b.price)}, down from ${money(b.previous_price)}`, href: page(b.id),
      })),
    });
  }

  const ended = (endedRes.data ?? []) as unknown as { business_id: string; display_name: string | null; stage: string; businesses: { name: string } }[];
  if (ended.length) {
    sections.push({
      title: "Listings that ended",
      note: "Taken off the sites: sold, withdrawn, or the seller may still talk.",
      items: ended.slice(0, MAX).map((t) => ({ title: nameOf(t.businesses, t), detail: `At ${t.stage} in the pipeline`, href: page(t.business_id) })),
    });
  }

  const acts = (actRes.data ?? []) as unknown as { who: string; text: string; business_id: string; businesses: { name: string } | null }[];
  const people = acts.filter((a) => a.who === "Tom" || a.who === "Chen");
  const forward = new Set(["Approached", "NDA signed", "Documents in", "First meet", "Deal analysis", "Deal bundle", "Pitch / offer", "Term sheet", "Due diligence", "Deal closed", "Completion"]);
  const moved = [...new Set(people.filter((a) => a.text.startsWith("Moved to ") && forward.has(a.text.slice(9))).map((a) => a.businesses?.name?.split(/[|–-]/)[0].trim().slice(0, 40) ?? ""))].filter(Boolean);
  const line = encouragement({
    moved, emailed: new Set((outRes.data ?? []).map((m) => m.business_id)).size,
    filed: people.filter((a) => a.text.startsWith("Added ") && a.text.includes("Drive folder")).length,
    named: people.filter((a) => a.text.startsWith("Renamed to ")).length, due: due.length,
  });

  if (aiAlert) {
    sections.push({ title: "AI spending", items: [{ title: "Worth a look", detail: aiAlert, href: `${site}/ai`, action: { label: "See spending", href: `${site}/ai` } }] });
  }

  const counts = [due.length && plural(due.length, "follow-up"), mail.length && plural(mail.length, "new email"), fresh.length && plural(fresh.length, "new match", "new matches")].filter(Boolean);
  const subject = maia?.back ? "Welcome back, Tom: here's what happened while you were away"
    : counts.length ? `Deal desk: ${counts.join(", ")}` : "Deal desk: your morning update";
  // Away: nothing goes until he's back. Maia's note alone is worth sending: it says where things stand.
  const send = !away && (sections.length > 0 || Boolean(maia));
  return { subject, html: html(line, sections, site, maia), text: text(line, sections, site, maia), send };
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const INK = "#1b1530", SOFT = "#5d5874", FAINT = "#9a95ad", VIOLET = "#6c47ff";

/** A rounded tile with a number and what it counts. */
function tile(label: string, lines: string[], tint: string, ink: string): string {
  return `<td width="33%" valign="top" style="padding:0 5px">
    <div style="background:${tint};border-radius:18px;padding:14px 14px 12px">
      <div style="font:700 11px/1 ${FONT};letter-spacing:.08em;text-transform:uppercase;color:${ink}">${esc(label)}</div>
      ${lines.map((l) => `<div style="font:500 13px/1.45 ${FONT};color:${INK};margin-top:6px">${esc(l)}</div>`).join("")}
    </div></td>`;
}

function maiaBlock(m: MorningNote | null, line: string, site: string): string {
  const opening = m ? `
      <div style="font:italic 400 19px/1.45 Georgia,'Times New Roman',serif;color:${INK}">&ldquo;${esc(m.opening.quote.replace(/^["“]|["”]$/g, ""))}&rdquo;</div>
      ${m.opening.by ? `<div style="font:600 12px/1 ${FONT};color:${FAINT};margin-top:8px;letter-spacing:.04em">${esc(m.opening.by.toUpperCase())}</div>` : ""}
      <div style="font:500 15px/1.55 ${FONT};color:${INK};margin-top:16px">${esc(m.opening.line)}</div>`
    : `<div style="font:500 15px/1.55 ${FONT};color:${INK}">${esc(line)}</div>`;
  const tiles = m ? `
    <tr><td style="padding:16px 23px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        ${tile(m.back ? "While away" : "You", [`${plural(m.tom.tasks, "task")} done`, ...(m.tom.emails ? [`${plural(m.tom.emails, "email")} sent`] : []),
          ...(m.tom.moved.length ? [`${plural(m.tom.moved.length, "deal")} moved`] : [])], "#efeaff", VIOLET)}
        ${tile("Agents", [`${plural(m.agents.replies, "reply", "replies")} read`, `${plural(m.agents.enquiries, "enquiry", "enquiries")} sent`,
          ...(m.agents.read ? [`${plural(m.agents.read, "deal")}' files read`] : [])], "#e6f7f1", "#13895f")}
        ${tile("Needs you", [plural(m.needs.tasks, "task"), ...(m.needs.emails ? [`${plural(m.needs.emails, "email")} to approve`] : [])], "#fff1e6", "#c2620e")}
      </tr></table>
    </td></tr>` : "";
  const busiest = m?.needs.deals.length ? `
    <tr><td style="padding:16px 28px 0">
      <div style="font:700 11px/1 ${FONT};letter-spacing:.08em;text-transform:uppercase;color:${FAINT};margin-bottom:9px">Where your tasks are</div>
      ${m.needs.deals.map((d) => `<a href="${esc(site)}/b/${encodeURIComponent(d.id)}#actions" style="display:inline-block;margin:0 6px 8px 0;padding:7px 13px;border-radius:999px;background:#f6f4fc;border:1px solid #ebe6fa;font:600 13px/1.2 ${FONT};color:${INK};text-decoration:none">${esc(d.name)} <span style="color:${VIOLET}">${d.tasks}</span></a>`).join("")}
    </td></tr>` : "";
  const learnt = m && (m.learnt.not_right || m.learnt.rules) ? `
    <tr><td style="padding:6px 28px 0"><div style="font:13px/1.5 ${FONT};color:${SOFT}">
      The agents learnt from ${plural(m.learnt.not_right, "correction")} of yours${m.learnt.rules ? `, and ${plural(m.learnt.rules, "new rule")} wait${m.learnt.rules === 1 ? "s" : ""} for your OK on the <a href="${esc(site)}/agent" style="color:${VIOLET}">Agents tab</a>` : ""}.
    </div></td></tr>` : "";
  return `
      <tr><td style="padding:26px 28px 0">${opening}</td></tr>${tiles}${busiest}${learnt}`;
}

function reviewBlock(m: MorningNote | null, site: string): string {
  if (!m?.review?.length) return "";
  return `
    <tr><td style="padding:30px 28px 6px">
      <div style="font:700 18px/1.3 ${FONT};color:${INK}">This week's &ldquo;Not right&rdquo; list</div>
      <div style="font:13px/1.45 ${FONT};color:${SOFT};margin-top:3px">For your weekly 15 minutes with Chen: close each one with a rule, a fix, or &ldquo;working as meant&rdquo;.</div>
    </td></tr>
    ${m.review.slice(0, 12).map((r) => `
    <tr><td style="padding:5px 28px">
      <div style="border-radius:16px;background:#fff6f6;border:1px solid #f8dcdc;padding:12px 15px">
        <div style="font:700 11px/1 ${FONT};letter-spacing:.06em;text-transform:uppercase;color:#c43d3d">${esc(r.agent)}${r.deal ? ` · <a href="${esc(site)}/b/${encodeURIComponent(r.business_id ?? "")}" style="color:#c43d3d">${esc(r.deal)}</a>` : ""}</div>
        <div style="font:500 14px/1.45 ${FONT};color:${INK};margin-top:6px">${esc(r.what)}</div>
        ${r.why ? `<div style="font:13px/1.45 ${FONT};color:${SOFT};margin-top:3px">Why: ${esc(r.why)}</div>` : ""}
      </div>
    </td></tr>`).join("")}`;
}

function html(line: string, sections: Section[], site: string, m: MorningNote | null = null): string {
  const date = new Date().toLocaleDateString("en-AU", { timeZone: "Australia/Perth", weekday: "long", day: "numeric", month: "long" });
  const block = (s: Section) => `
    <tr><td style="padding:30px 28px 4px">
      <div style="font:700 18px/1.3 ${FONT};color:${INK}">${esc(s.title)}</div>
      ${s.note ? `<div style="font:13px/1.45 ${FONT};color:${SOFT};margin-top:3px">${esc(s.note)}</div>` : ""}
    </td></tr>
    ${s.items.map((i) => `
    <tr><td style="padding:5px 28px">
      <div style="border-radius:16px;background:#faf9fe;border:1px solid #efecf8;padding:13px 15px">
        <a href="${esc(i.href)}" style="font:600 15px/1.35 ${FONT};color:${INK};text-decoration:none">${esc(i.title)}</a>
        <div style="font:13px/1.5 ${FONT};color:${SOFT};margin-top:3px">${esc(i.detail)}</div>
        ${i.action ? `<div style="margin-top:10px"><a href="${esc(i.action.href)}" style="display:inline-block;background:${VIOLET};color:#ffffff;font:600 13px/1 ${FONT};text-decoration:none;padding:9px 16px;border-radius:999px">${esc(i.action.label)}</a></div>` : ""}
      </div>
    </td></tr>`).join("")}
    ${s.more ? `<tr><td style="padding:4px 28px 0"><a href="${esc(s.more.href)}" style="font:600 13px ${FONT};color:${VIOLET};text-decoration:none">${esc(s.more.label)} &rarr;</a></td></tr>` : ""}`;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#f1eefa">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1eefa"><tr><td align="center" style="padding:28px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:28px;overflow:hidden;box-shadow:0 18px 50px -24px rgba(60,30,140,.35)">
      <tr><td style="background-color:#6c47ff;background-image:linear-gradient(135deg,#5b3cf5 0%,#8f5cff 45%,#e07bd8 80%,#ffb1a8 100%);padding:30px 28px 28px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td valign="middle" style="padding-right:14px">
            <div style="width:46px;height:46px;border-radius:50%;background-color:#ffffff;background-image:radial-gradient(circle at 32% 30%,#ffffff 0%,#d9ccff 30%,#9f7bff 62%,#ff9fd0 100%);box-shadow:0 0 0 4px rgba(255,255,255,.25)"></div>
          </td>
          <td valign="middle">
            <div style="font:700 24px/1.2 ${FONT};color:#ffffff">${m?.back ? "Welcome back, Tom" : "Good morning, Tom"}</div>
            <div style="font:500 13px/1.4 ${FONT};color:rgba(255,255,255,.82);margin-top:3px">${esc(date)} · from Maia and the agents</div>
          </td>
        </tr></table>
      </td></tr>
      ${maiaBlock(m, line, site)}
      ${sections.map(block).join("")}
      ${reviewBlock(m, site)}
      <tr><td style="padding:32px 28px 30px" align="left">
        <a href="${esc(site)}" style="display:inline-block;background:${INK};color:#ffffff;font:600 14px/1 ${FONT};text-decoration:none;padding:13px 22px;border-radius:999px">Open the desk</a>
        <a href="${esc(site)}/pipeline" style="display:inline-block;margin-left:8px;border:1.5px solid #ddd5fb;color:${VIOLET};font:600 14px/1 ${FONT};text-decoration:none;padding:12px 20px;border-radius:999px">Pipeline</a>
        <div style="font:12px/1.55 ${FONT};color:${FAINT};margin-top:22px">Written by Maia from the desk's own records. Sent from your own Google account, only to you.</div>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
}

function text(line: string, sections: Section[], site: string, m: MorningNote | null = null): string {
  const top = m ? [`"${m.opening.quote}"${m.opening.by ? ` (${m.opening.by})` : ""}`, "", m.opening.line,
    "", `You: ${plural(m.tom.tasks, "task")} done. Agents: ${plural(m.agents.replies, "reply", "replies")} read. Needs you: ${plural(m.needs.tasks, "task")}.`] : [line];
  return [m?.back ? "Welcome back, Tom" : "Good morning, Tom", "", ...top, "",
    ...sections.flatMap((s) => [s.title.toUpperCase(), ...s.items.map((i) => `- ${i.title}: ${i.detail}\n  ${i.action ? i.action.href : i.href}`), ""]),
    ...(m?.review?.length ? ["THIS WEEK'S NOT RIGHT LIST", ...m.review.slice(0, 12).map((r) => `- ${r.agent}${r.deal ? ` (${r.deal})` : ""}: ${r.what}${r.why ? `. Why: ${r.why}` : ""}`), ""] : []),
    `Open the desk: ${site}`].join("\n");
}

