/**
 * The task manager: the one next move of a deal. Every active deal always has exactly one, and it says whose it is and
 * by when. Worked out fresh from what the desk knows (stage, emails, tasks, reviews, history), never stored, so it can't
 * drift from the facts. Rules, not AI. The first rule that fits wins, so the order below is the order of importance.
 * The Dashboard and the business pages ask these questions, the same for Tom and Chen; /next lists every one.
 */
import { isNda } from "./nda.ts";
import { addDays } from "./agenda-rules.ts";
import { comesBack } from "./comes-back.ts";
import { type HistoryRow, saidPass } from "./said-pass.ts";
import { daysBetween, FOLLOW_UP_DAYS } from "./steps.ts";
import { type ActionRow, automatic, documents, type DraftRow, type MailRow, senderName } from "./waiting.ts";

export type Answer = { key: string; label: string };
export type Move = {
  /** Which question this is, or what is being waited for. */
  state: string;
  whose: "tom" | "other" | "agent";
  /** A question for Tom, or one line on what the others are doing. */
  text: string;
  answers: Answer[];
  who: string | null;
  /** Tom: the day he planned it for, or null for now. Others and agents: the day it comes back to Tom if nothing happens. */
  until: string | null;
  /** The fact it rests on, in plain words. */
  why: string;
  /** An agent's job that should have been finished by now: something is broken. */
  late?: boolean;
};

export type Task = ActionRow & { decided_by?: string | null; decided_at?: string | null };
export type Mail = MailRow & { body?: string | null; plan?: { needs_tom?: boolean; note?: string } | null };
export type Facts = {
  id: string; name: string; stage: string; seller: string | null;
  approachedOn: string | null; followedUpOn: string | null; meetingOn: string | null;
  nextStep: string | null; nextDue: string | null;
  note: { text: string; by: string | null; at: string } | null;
  /** The agent can fill this listing's form, so the follow-ups are its job. */
  agentSends: boolean;
  enquiry: { status: string; follow_ups: number | null; requested_at: string; updated_at: string; sent_at: string | null } | null;
  mail: Mail[]; tasks: Task[]; drafts: DraftRow[]; history: HistoryRow[];
  review: { at: string; recommend: string | null } | null;
  bundleAt: string | null;
};

/** Days without an answer before it's Tom's move again. */
export const CHASE_DAYS = 4;
const EARLY = ["Shortlist", "Approached"];
const PASS: Answer = { key: "pass", label: "Pass" };
const ASK: Answer = { key: "ask", label: "Ask for more first" };
const MEET: Answer = { key: "meet", label: "Meet the owner" };
const CHASE: Answer[] = [{ key: "nudge", label: "Send a reminder" }, { key: "called", label: "I called them" }, PASS];

/** Tom's note is itself a job to do: "Need to send specific questions to BR", "Contact the broker". */
const TO_DO = /^(?:tom\s+)?(?:needs? to|contact|call|ring|phone|email|e-mail|send|ask|book|schedule|arrange|follow up with|reply|check|get)\b/i;
const DECIDED = /^(?:Ask for more first|Let's meet the owner|Build the deal bundle|Pressed (?:Meet|Continue|Bundle)|Said yes)/;

export const perth = (at: string) => (at.length === 10 ? at : new Date(Date.parse(at) + 8 * 3600e3).toISOString().slice(0, 10));
const newest = (...at: (string | null | undefined)[]) => at.filter(Boolean).map((a) => (a!.length === 10 ? `${a}T00:00:00` : a!)).sort().pop() ?? "";
const short = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });

/** The next move, or null for a deal that is over (passed, or bought). */
export function nextMove(f: Facts, today: string): Move | null {
  if (["Passed", "Completion", "Archived"].includes(f.stage)) return null;
  const mail = f.mail.filter((m) => m.checked !== "other" && m.checked !== "none").sort((a, b) => b.sent_at.localeCompare(a.sent_at));
  const real = mail.filter((m) => !automatic(m));
  const lastOut = mail.find((m) => !m.incoming) ?? null;
  const lastIn = real.find((m) => m.incoming) ?? null;
  const who = (lastIn ? senderName(lastIn.sender).split("|")[0].trim() : f.seller) || "The broker";
  const them = who.replace(/^The broker$/, "the broker");
  const open = f.tasks.filter((t) => t.status === "open");
  const kind = (t: Task) => t.payload?.kind ?? "";
  const task = (...kinds: string[]) => open.find((t) => kinds.includes(kind(t)));
  const tom = (state: string, text: string, answers: Answer[], why: string, until: string | null = null): Move =>
    ({ state, whose: "tom", text, answers, who: null, until: until && until > today ? until : null, why });
  /** Someone else's move until a day. Once that day has passed, chasing them is Tom's move. */
  const wait = (state: string, text: string, until: string, why: string, late: { text: string; answers?: Answer[] }): Move =>
    until >= today ? { state, whose: "other", text, answers: [], who, until, why }
      : tom(`${state}_late`, late.text, late.answers ?? CHASE, `${why}. Nothing since, and ${short(until)} has passed`);
  /** An agent's job, and the day it should be done by. Past that day it's an alarm, not a date that has gone. */
  const agent = (state: string, text: string, until: string, why: string): Move => until >= today
    ? { state, whose: "agent", text, answers: [], who: null, until, why }
    : { state, whose: "agent", text, answers: [], who: null, until: null, why: `${why}. It should have been done by ${short(until)}`, late: true };

  // 1. He said he's passing, in any box, and the deal is still here.
  const pass = saidPass(f.history)[0];
  if (pass) return tom("said_pass", "You said you're passing. Move it to Passed?", [PASS, { key: "keep", label: "Keep it" }], `You wrote "${pass.words}" on ${short(perth(pass.at))}`);

  // 2. Something is ready and only needs his answer.
  const email = f.drafts.find((d) => d.status === "proposed");
  if (email) return tom("approve_email", email.question || "Send this email?", [{ key: "send", label: "Read and send" }, PASS], `An agent wrote it on ${short(perth(email.made_at ?? today))}`);
  const nda = task("nda");
  if (nda) return tom("nda", "Sign the NDA?", [{ key: "signed", label: "Signed on their form" }, { key: "upload", label: "Upload the signed NDA" }, PASS], nda.title);
  const words = task("read_send", "not_available");
  if (words) return tom(kind(words), words.title, [{ key: "yes", label: "Yes" }, PASS], "Waiting for your yes");

  // 3. Meetings: a booked one is waited for; the day after, ask how it went.
  const notesIn = f.history.some((h) => /^Added notes from the meeting/.test(h.text) && f.meetingOn && perth(h.at) >= f.meetingOn);
  if (f.meetingOn && f.meetingOn >= today) return { state: "meeting", whose: "other", text: "Meeting with the owner", answers: [], who, until: f.meetingOn, why: `Booked for ${short(f.meetingOn)}` };
  if (task("meeting_notes") || (f.stage === "First meet" && f.meetingOn && !notesIn)) {
    return tom("notes", "How did the meeting go?", [{ key: "notes", label: "Add your notes" }, PASS], f.meetingOn ? `You met on ${short(f.meetingOn)}` : "The meeting has been");
  }

  // 4. A step Tom gave a day himself.
  if (f.nextStep && f.nextDue) return tom("own_step", f.nextStep, [{ key: "done", label: "Done" }, PASS], `You set it for ${short(f.nextDue)}`, f.nextDue);

  // 5. The emails name a day to pick it up again. Tom's own promise is his move on that day; theirs is waited for.
  const since = newest(lastOut?.sent_at, lastIn?.sent_at);
  // What he did since, that no copied email shows yet: an email on its way from here, or his own note ("Called them").
  const ownNote = f.note && f.note.by !== "Agent" && f.note.by ? f.note : null;
  const written = f.drafts.filter((d) => ["queued", "sending", "sent"].includes(d.status)).map((d) => d.made_at ?? "").sort().pop() ?? "";
  const named = lastOut?.body ? comesBack(lastOut.body, perth(lastOut.sent_at)) : null;
  const promise = named && !(written > lastOut!.sent_at) && !(ownNote && ownNote.at > lastOut!.sent_at && !TO_DO.test(ownNote.text) && perth(ownNote.at) >= named) ? named : null;
  const newMail = lastIn && lastIn.sent_at > (lastOut?.sent_at ?? "") && !(written > lastIn.sent_at) ? lastIn : null;
  const offer = (text: string, why: string, until: string | null = null) =>
    tom("offer_answer", text, [{ key: "accept", label: "Accept" }, { key: "counter", label: "Send a counter" }, PASS], why, until);
  if (promise && !(newMail && (newMail.plan?.needs_tom === true || perth(newMail.sent_at) >= promise))) {
    const why = `Your email on ${short(perth(lastOut!.sent_at))} named the week of ${short(promise)}`;
    // At the offer they had already written: what he owes them is an answer to that.
    if (f.stage === "Pitch / offer" && lastIn) return offer(`You told ${them} you'd get back to them. What do you want to say to their offer?`, why, promise);
    return tom("promised", `You told ${them} you'd be back in touch. Write to them now?`, [{ key: "write", label: "Write to them" }, { key: "called", label: "I called them" }, PASS],
      why, promise);
  }
  const theirs = newMail?.body ? comesBack(newMail.body, perth(newMail.sent_at)) : null;
  if (theirs && newMail?.plan?.needs_tom !== true) {
    return wait("comes_back", `${who} picks it up again then`, theirs, `Their email on ${short(perth(newMail!.sent_at))} named the date`, { text: `${who} hasn't come back as they said. Chase them?` });
  }

  // 6. The review is ready and he hasn't chosen yet. Asked as the real question, whatever the broker's latest reminder says.
  const decide = task("decide");
  const chose = f.review ? newest(f.history.find((h) => DECIDED.test(h.text) && h.at > f.review!.at)?.at, ownNote && ownNote.at > f.review.at ? ownNote.at : null,
    lastOut && lastOut.sent_at > f.review.at ? lastOut.sent_at : null) : "";
  if (["NDA signed", "Documents in"].includes(f.stage) && f.review && (decide || !chose)) {
    return tom("review", "Meet the owner, ask for more, or pass?", [MEET, ASK, PASS], decide?.title ?? `The review was ready on ${short(perth(f.review.at))}, and you haven't chosen yet`);
  }

  // 7. They wrote last, and it needs him. "Not needed" from Tom settles an email; a tick ("I've read it") doesn't answer it.
  const settled = (m: Mail) => m.plan?.needs_tom === false
    || f.tasks.some((t) => t.status === "skipped" && ["Tom", "Chen"].includes(t.decided_by ?? "") && [`reply:${m.gmail_id}`, `agent:${m.gmail_id}`, `docs:${m.gmail_id}`].includes(t.key ?? ""));
  const unsent = ["Needs you", "Stopped"].includes(f.enquiry?.status ?? "");
  if (newMail && !settled(newMail)) {
    const day = short(perth(newMail.sent_at));
    if (f.stage === "Pitch / offer") return offer("They answered your offer. What do you want to say?", `${who} wrote on ${day}`);
    if (!EARLY.includes(f.stage) || (newMail.sent_at > (f.enquiry?.sent_at ?? f.approachedOn ?? "") && !unsent)) {
      return tom("reply", `${who} wrote back. What do you want to say?`, [{ key: "write", label: "Write back" }, PASS], `${who} wrote on ${day}: ${newMail.subject ?? "no subject"}`);
    }
  }

  // 8. A job on his list. One an email has already overtaken doesn't count.
  const theirJob = (t: Task) => ["which_deal", "calendar_add"].includes(kind(t)) || Boolean((t.payload as { routed?: unknown } | null)?.routed && !(t.payload as { why_not?: unknown }).why_not);
  const job = open.filter((t) => !theirJob(t) && !(["inbox", "next_step", "other", ""].includes(kind(t)) && t.proposed_by === "Agent" && !t.payload?.own && (lastOut?.sent_at ?? "") > (t.payload?.told?.at ?? t.created_at)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (job) {
    const day = job.payload?.due_on ?? null;
    if (kind(job) === "send_form") return tom("send_form", "The site blocked the agent. Send this one yourself?", [{ key: "sent", label: "I sent it" }, { key: "called", label: "I called them" }, PASS], job.title, day);
    if (kind(job) === "download") return tom("download", "The documents didn't arrive. Get them, or ask again?", [{ key: "uploaded", label: "Add the documents" }, { key: "nudge", label: "Ask again" }, PASS], job.title, day);
    const call = /^call\b/i.test(job.title);
    return tom("job", job.title, [{ key: call ? "called" : "done", label: call ? "I called them" : "Done" }, PASS], `On your list since ${short(perth(job.created_at))}`, day);
  }

  // 9. His own note says what he means to do, and nothing has gone out since.
  if (ownNote && TO_DO.test(ownNote.text) && perth(ownNote.at) >= perth(newest(lastOut?.sent_at, f.followedUpOn, "2000-01-01"))) {
    const call = /^(?:contact|call|ring|phone)\b/i.test(ownNote.text);
    return tom("own_note", ownNote.text, [{ key: call ? "called" : "done", label: call ? "I called them" : "Done" }, PASS], `Your note from ${short(perth(ownNote.at))}`);
  }

  // 10. The Sender has it. It sends all day from 8am to 8pm, so a day is plenty.
  if (f.enquiry && ["Queued", "Sending"].includes(f.enquiry.status)) {
    const n = f.enquiry.follow_ups ?? 0;
    return agent("sending", n ? `The Sender sends follow-up ${n}` : "The Sender sends the first enquiry", addDays(perth(f.enquiry.updated_at), 1), `In the queue since ${short(perth(f.enquiry.updated_at))}`);
  }
  const handled = ownNote && !TO_DO.test(ownNote.text) && ownNote.at > (f.enquiry?.updated_at ?? "");
  if (unsent && !handled && EARLY.includes(f.stage)) {
    return tom("send_form", "The site blocked the agent. Send it yourself, or call?", [{ key: "sent", label: "I sent it" }, { key: "called", label: "I called them" }, PASS], "The Sender couldn't finish the form");
  }

  // 11. Nothing special: what this stage waits for.
  const contact = perth(newest(since, written, f.followedUpOn, f.approachedOn, ownNote?.at) || today);
  const quiet = (state: string, text: string, why: string, late: string) => wait(state, text, addDays(contact, CHASE_DAYS), why, { text: late });
  switch (f.stage) {
    case "Shortlist":
      return tom("start", "Write to the broker?", [{ key: "interested", label: "Interested" }, PASS], "On the Shortlist, and no enquiry has gone");
    case "Approached": return approached(f, today, { tom, agent, who });
    case "NDA signed": {
      const file = documentsIn(f, mail);
      if (file) return reading(file, today, { tom, agent });
      return quiet("documents", `${who} sends the documents`, `The NDA is signed. Last contact ${short(contact)}`, `No documents from ${them} yet. Chase them?`);
    }
    case "Documents in":
      if (!f.review) return reading(documentsIn(f, mail) ?? contact, today, { tom, agent });
      return quiet("answer", `${who} answers you`, `You chose on ${short(perth(chose))}. Last contact ${short(contact)}`, `${who} hasn't answered. Chase them?`);
    case "First meet":
      if (notesIn) return tom("after_meeting", "Build the deal bundle, or pass?", [{ key: "bundle", label: "Build the bundle" }, { key: "ask", label: "Ask the owner more" }, PASS], "Your meeting notes are in");
      return quiet("meeting_time", `${who} offers a time to meet`, `Last contact ${short(contact)}`, `No meeting time from ${them} yet. Chase them?`);
    case "Deal analysis":
      return tom("after_meeting", "Build the deal bundle, or pass?", [{ key: "bundle", label: "Build the bundle" }, { key: "ask", label: "Ask the owner more" }, PASS], "It's at Deal analysis, and nothing else is open");
    case "Deal bundle":
      if (f.bundleAt || /bundle (?:is |was )?(?:built|ready|done|finished)/i.test(f.note?.text ?? "")) {
        return tom("pitch", "The bundle is ready. Ask for a pitch meeting?", [{ key: "pitch", label: "Ask for times" }, PASS], "The deal bundle is filled in");
      }
      return tom("bundle", "Is the deal bundle ready?", [{ key: "uploaded", label: "Upload the bundle" }, { key: "in_folder", label: "It's in the folder" }, PASS], "It's at Deal bundle, and there's no bundle yet");
    case "Pitch / offer":
      return quiet("offer", `${who} answers your offer`, `Last contact ${short(contact)}`, `${who} hasn't answered your offer. Chase them?`);
    default:
      return tom("own_step", f.nextStep || `What's the next step at ${f.stage}?`, [{ key: "done", label: "Done" }, PASS], `It's at ${f.stage}`, f.nextDue);
  }
}

type Say = { tom: (state: string, text: string, answers: Answer[], why: string, until?: string | null) => Move; agent: (state: string, text: string, until: string, why: string) => Move };

/** No answer yet to the approach: the follow-ups at 5, 12 and 20 days, then a call or a pass. */
function approached(f: Facts, today: string, say: Say & { who: string }): Move {
  const first = f.approachedOn ?? perth(f.enquiry?.sent_at ?? today);
  // Follow-ups done by the Sender, by an email from the desk, by hand, or ticked on the list all count.
  const ticked = f.tasks.filter((t) => t.status === "done" && /^follow:follow_up_(\d)$/.test(t.key ?? "")).map((t) => Number(t.key!.slice(-1)));
  const mailed = f.drafts.filter((d) => d.status === "sent" && d.template.startsWith("follow_up_")).length;
  const sent = Math.max(f.enquiry?.follow_ups ?? 0, mailed, f.followedUpOn && f.followedUpOn > first ? 1 : 0, ...ticked);
  const tickedAt = f.tasks.filter((t) => t.status === "done" && t.key?.startsWith("follow:")).map((t) => t.decided_at).sort().pop();
  const ownNote = f.note?.by && f.note.by !== "Agent" ? f.note.at : null;
  const last = perth(newest(first, f.followedUpOn, f.enquiry?.sent_at, tickedAt, ownNote));
  const why = `Approached ${short(first)}, ${sent ? `${sent} follow-up${sent === 1 ? "" : "s"}, last contact ${short(last)}` : "no follow-up yet"}`;
  if (sent >= FOLLOW_UP_DAYS.length) {
    const day = addDays(last, 7);
    if (day > today) return { state: "broker", whose: "other", text: `${say.who} answers`, answers: [], who: say.who, until: day, why };
    return say.tom("silent", "Three follow-ups and no answer. Call, or pass?", [{ key: "called", label: "I called them" }, PASS], why);
  }
  const due = [addDays(first, FOLLOW_UP_DAYS[sent]), addDays(last, CHASE_DAYS)].sort().pop()!;
  if (due > today) return { state: "broker", whose: "other", text: `${say.who} answers. ${f.agentSends ? "The agent follows up" : "A follow-up is due"} then`, answers: [], who: say.who, until: due, why };
  if (f.agentSends) return say.agent("follow_up", `The agent sends follow-up ${sent + 1}`, addDays(due, 1), why);
  return say.tom("follow_up", `Follow-up ${sent + 1} is due, ${daysBetween(first, today)} days and no reply. Send it?`, [{ key: "send", label: "Send the follow-up" }, { key: "called", label: "I called them" }, PASS], why);
}

/** The day the broker's documents came in: by email, or a file Tom put in the folder. The NDA itself isn't one. */
function documentsIn(f: Facts, mail: Mail[]): string | null {
  const file = /^Added (.+\.(?:pdf|xlsx?|docx?|csv|pptx?)) to the Drive folder/i;
  const days = [
    ...mail.filter((m) => m.incoming && documents(m.attachments).some((a) => !isNda(a))).map((m) => perth(m.sent_at)),
    ...f.history.filter((h) => { const m = file.exec(h.text); return m && !isNda(m[1]); }).map((h) => perth(h.at)),
  ].sort();
  return days.pop() ?? null;
}

/** Documents are here and there's no review: the reader has a day. After that it's stuck, and Tom decides without it. */
function reading(arrived: string, today: string, say: Say): Move {
  if (addDays(arrived, 1) >= today) return say.agent("reading", "The reader goes through the documents", addDays(arrived, 1), `Documents arrived ${short(arrived)}`);
  return { ...say.tom("unread", "The documents are here, but no review came. Meet, ask for more, or pass?", [MEET, ASK, PASS], `Documents arrived ${short(arrived)}, and the reader hasn't reviewed them`), late: true };
}
