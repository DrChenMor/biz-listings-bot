import assert from "node:assert/strict";
import { test } from "node:test";
import { comesBack } from "../lib/comes-back.ts";
import { type Facts, type Mail, nextMove, type Task } from "../lib/next-move.ts";
import { toFacts } from "../lib/next-move-facts.ts";

// Every business and person here is made up.
const TODAY = "2026-12-28";
const facts = (over: Partial<Facts>): Facts => ({
  id: "b", name: "Test Studio", stage: "Approached", seller: "Jo Broker / Brokers Co", approachedOn: "2026-12-01", followedUpOn: null, meetingOn: null,
  nextStep: null, nextDue: null, note: null, agentSends: true, enquiry: null, mail: [], tasks: [], drafts: [], history: [], review: null, bundleAt: null, ...over,
});
const mail = (over: Partial<Mail>): Mail => ({ gmail_id: "m1", business_id: "b", thread_id: "t", sent_at: "2026-12-27T02:00:00Z", incoming: true,
  sender: "Jo Broker <jo@brokers.example>", subject: "Re: Test Studio", attachments: [], checked: "this", body: "Hello", plan: null, ...over });
const task = (kind: string, over: Partial<Task> = {}): Task => ({ id: 1, business_id: "b", key: `k:${kind}`, kind: "ask", title: `A ${kind} task`, detail: null, proposed_by: "Agent",
  status: "open", created_at: "2026-12-26T02:00:00Z", payload: { kind }, ...over }) as Task;
const enquiry = (over: Partial<NonNullable<Facts["enquiry"]>> = {}) => ({ status: "Sent", follow_ups: 0, requested_at: "2026-12-01T02:00:00Z", updated_at: "2026-12-01T02:00:00Z", sent_at: "2026-12-01T02:00:00Z", ...over });
const draft = (over: object = {}) => ({ id: 1, business_id: "b", template: "Questions", status: "proposed", in_gmail_at: null, gmail_message_id: null, error: null, question: "Can I send these questions?", made_at: "2026-12-27T01:00:00Z", ...over });
const tom = (text: string, at = "2026-12-20T02:00:00Z") => ({ business_id: "b", who: "Tom", text, at });
const move = (over: Partial<Facts>, today = TODAY) => nextMove(facts(over), today)!;
const labels = (m: { answers: { label: string }[] }) => m.answers.map((a) => a.label);
const review = { at: "2026-12-20T02:00:00Z", recommend: "more_info" };

test("Approached: the broker's move until the next follow-up, then the agent's, or Tom's where the agent can't send", () => {
  const waiting = move({ approachedOn: "2026-12-26" });
  assert.deepEqual([waiting.whose, waiting.until], ["other", "2026-12-31"]);
  assert.equal(move({ approachedOn: "2026-12-23" }).whose, "agent");
  const byHand = move({ approachedOn: "2026-12-20", agentSends: false });
  assert.deepEqual([byHand.whose, byHand.state], ["tom", "follow_up"]);
  assert.match(byHand.text, /Follow-up 1 is due/);
});

test("Approached: a follow-up dated the day of the approach is the approach itself", () => {
  assert.match(move({ approachedOn: "2026-12-20", followedUpOn: "2026-12-20", agentSends: false }).text, /Follow-up 1/);
  assert.match(move({ approachedOn: "2026-12-10", followedUpOn: "2026-12-16", agentSends: false }).text, /Follow-up 2/);
});

test("Approached: blocked by the site, it's Tom's; after three follow-ups, call or pass", () => {
  const blocked = move({ enquiry: enquiry({ status: "Needs you" }), tasks: [task("send_form", { title: "Send follow-up 3 yourself" })] });
  assert.deepEqual(labels(blocked), ["I sent it", "I called them", "Pass"]);
  assert.equal(move({ enquiry: enquiry({ status: "Needs you" }) }).state, "send_form");
  const three = enquiry({ follow_ups: 3, sent_at: "2026-12-18T02:00:00Z" });
  assert.deepEqual(labels(move({ approachedOn: "2026-11-20", enquiry: three })), ["I called them", "Pass"]);
  const stillFresh = move({ approachedOn: "2026-11-20", enquiry: { ...three, sent_at: "2026-12-26T02:00:00Z" } });
  assert.deepEqual([stillFresh.whose, stillFresh.until], ["other", "2027-01-02"]);
});

test("in the Sender's queue it's the agent's, and an alarm once it should have gone", () => {
  const queued = move({ enquiry: enquiry({ status: "Queued", follow_ups: 2, updated_at: "2026-12-28T01:00:00Z" }) });
  assert.deepEqual([queued.whose, queued.until, queued.late], ["agent", "2026-12-29", undefined]);
  const stuck = move({ enquiry: enquiry({ status: "Queued", updated_at: "2026-12-20T01:00:00Z" }) });
  assert.deepEqual([stuck.whose, stuck.until, stuck.late], ["agent", null, true]);
});

test("NDA arrives: sign it, upload it or pass; signed, the broker's move for four days", () => {
  assert.deepEqual(labels(move({ tasks: [task("nda")] })), ["Signed on their form", "Upload the signed NDA", "Pass"]);
  const signed = { stage: "NDA signed", mail: [mail({ incoming: false, sent_at: "2026-12-26T02:00:00Z" })] };
  assert.deepEqual([move(signed).whose, move(signed).until], ["other", "2026-12-30"]);
  const late = move(signed, "2026-12-31");
  assert.deepEqual([late.whose, late.state], ["tom", "documents_late"]);
});

test("documents: the reader's move for a day, then Tom's and marked as stuck", () => {
  const added = (at: string) => ({ stage: "NDA signed", history: [tom("Added Business Profile.pdf to the Drive folder", at)] });
  assert.equal(move(added("2026-12-28T02:00:00Z")).whose, "agent");
  const stuck = move(added("2026-12-17T02:00:00Z"));
  assert.deepEqual([stuck.whose, stuck.state, stuck.late], ["tom", "unread", true]);
  assert.equal(move({ stage: "NDA signed", history: [tom("Added Signed NDA.pdf to the Drive folder", "2026-12-27T02:00:00Z")] }).state, "documents_late");
});

test("Documents in: meet, ask or pass; once he chose, the broker's move, then chase", () => {
  assert.deepEqual(labels(move({ stage: "Documents in", review })), ["Meet the owner", "Ask for more first", "Pass"]);
  const chose = { stage: "Documents in", review, history: [tom("Ask for more first", "2026-12-26T02:00:00Z")], mail: [mail({ incoming: false, sent_at: "2026-12-26T03:00:00Z" })] };
  assert.deepEqual([move(chose).whose, move(chose).until], ["other", "2026-12-30"]);
  assert.equal(move(chose, "2027-01-03").state, "answer_late");
});

test("Documents in: an email written for him is one question, send or pass", () => {
  const m = move({ stage: "Documents in", review, drafts: [draft()] });
  assert.deepEqual([m.state, m.text], ["approve_email", "Can I send these questions?"]);
});

test("Documents in: his own note to do something is the move, until he writes", () => {
  const note = { text: "Need to send specific questions to the broker", by: "Tom", at: "2026-12-21T02:00:00Z" };
  assert.equal(move({ stage: "Documents in", review, note }).state, "own_note");
  assert.notEqual(move({ stage: "Documents in", review, note, mail: [mail({ incoming: false, sent_at: "2026-12-27T02:00:00Z" })] }).state, "own_note");
});

test("First meet: wait for the day, then ask how it went, then build or pass", () => {
  const met = { stage: "First meet", meetingOn: "2026-12-28" };
  assert.deepEqual([move(met).whose, move(met).until], ["other", "2026-12-28"]);
  assert.equal(move(met, "2026-12-29").state, "notes");
  const notes = { ...met, history: [tom("Added notes from the meeting on 28 Dec", "2026-12-28T09:00:00Z")] };
  assert.deepEqual(labels(move(notes, "2026-12-29")), ["Build the bundle", "Ask the owner more", "Pass"]);
});

test("Deal bundle: ready? then ask for a pitch meeting", () => {
  assert.equal(move({ stage: "Deal bundle" }).state, "bundle");
  assert.deepEqual(labels(move({ stage: "Deal bundle", bundleAt: "2026-12-20T02:00:00Z" })), ["Ask for times", "Pass"]);
});

test("Pitch / offer: the seller's answer is the move even when a task about it was ticked", () => {
  const ticked = task("inbox", { key: "agent:m1", status: "done", decided_by: "Tom" });
  const m = move({ stage: "Pitch / offer", mail: [mail({})], tasks: [ticked] });
  assert.deepEqual([m.state, labels(m)], ["offer_answer", ["Accept", "Send a counter", "Pass"]]);
  const sent = move({ stage: "Pitch / offer", mail: [mail({ incoming: false })] });
  assert.deepEqual([sent.whose, sent.until], ["other", "2026-12-31"]);
});

test("Tom marked their email Not needed: it doesn't come back", () => {
  const skipped = task("inbox", { key: "agent:m1", status: "skipped", decided_by: "Tom" });
  assert.notEqual(move({ stage: "Pitch / offer", mail: [mail({})], tasks: [skipped] }).state, "offer_answer");
});

test("he said he's passing: that comes before everything", () => {
  const m = move({ stage: "Documents in", review, drafts: [draft()], history: [tom("Said no: Can I send these questions? (I want to pass on this business)")] });
  assert.deepEqual([m.state, labels(m)], ["said_pass", ["Pass", "Keep it"]]);
  assert.notEqual(move({ stage: "Deal analysis", history: [tom("Moved to Deal analysis", "2026-12-21T02:00:00Z"), tom("Not needed: Decide. Why: I will pass on this business")] }).state, "said_pass");
});

test("a day named in the emails holds the deal until then", () => {
  const promised = { stage: "Deal bundle", mail: [mail({ incoming: false, sent_at: "2026-12-19T02:00:00Z", body: "I'm away camping. Can we touch base in the week starting 28/12/2026?" }),
    mail({ gmail_id: "m2", sent_at: "2026-12-20T02:00:00Z", body: "No problem, enjoy!" })] };
  assert.deepEqual([move(promised, "2026-12-22").whose, move(promised, "2026-12-22").until], ["tom", "2026-12-28"]);
  assert.deepEqual([move(promised).state, move(promised).until], ["promised", null]);
  assert.equal(move({ ...promised, stage: "Pitch / offer" }).state, "offer_answer");
  const theirs = { stage: "Documents in", review, history: [tom("Let's meet the owner", "2026-12-20T05:00:00Z")],
    mail: [mail({ sent_at: "2026-12-21T02:00:00Z", body: "The owner is unavailable until end of January but is keen to talk." })] };
  assert.deepEqual([move(theirs).whose, move(theirs).until], ["other", "2027-01-25"]);
  assert.equal(move(theirs, "2027-01-26").state, "comes_back_late");
});

test("dates are read only from clear wording, never from the quoted email", () => {
  assert.equal(comesBack("I'll be away this week, so it might be early the following week.", "2026-12-20"), "2026-12-28");
  assert.equal(comesBack("Let's talk after the new year.", "2026-12-20"), "2027-01-04");
  assert.equal(comesBack("Financials are for the year ended 30/06/2026.", "2026-12-20"), null);
  assert.equal(comesBack("Thanks!\nOn Sat, 19 Dec 2026 at 10:00, Tom wrote:\n> until 28/12/2026", "2026-12-20"), null);
  assert.equal(comesBack("Closed from 24/12/2025.", "2026-12-20"), null);
});

test("every stage with nothing else known has exactly one move, with answers if it's Tom's and no passed date", () => {
  for (const stage of ["Shortlist", "Approached", "NDA signed", "Documents in", "First meet", "Deal analysis", "Deal bundle", "Pitch / offer", "Term sheet", "Due diligence", "Deal re-work", "Deal closed"]) {
    for (const approachedOn of [null, "2026-11-01", "2026-12-27"]) {
      for (const enq of [null, enquiry(), enquiry({ status: "Queued" }), enquiry({ status: "Needs you" })]) {
        const m = move({ stage, approachedOn, enquiry: enq });
        assert.ok(m && m.text && m.why, stage);
        if (m.whose === "tom") assert.ok(m.answers.some((a) => a.key === "pass"), `${stage} can always be passed`);
        else assert.ok(m.until || m.late, `${stage} comes back`);
        assert.ok(!m.until || m.until >= TODAY, `${stage} has a passed date`);
      }
    }
  }
  assert.equal(nextMove(facts({ stage: "Passed" }), TODAY), null);
});

test("the desk's rows become the facts: the agent sends only where it can use the site", () => {
  const rows = { tracking: [{ business_id: "b", stage: "Approached", approached_on: "2026-12-01" }], businesses: [{ id: "b", name: "Test Studio", site: "bsale", kind: "sale", url: "https://x.example", seller: "Jo Broker / Brokers Co" }],
    mail: [], actions: [], drafts: [], enquiries: [], evaluations: [], worksheets: [], activity: [] };
  const [f] = toFacts(rows, ["bsale"]);
  assert.deepEqual([f.name, f.seller, f.agentSends], ["Test Studio", "Jo Broker", true]);
  assert.equal(toFacts(rows, [])[0].agentSends, false);
});

test("every answer leads on: a reminder or a call counts at once, before the email is copied back", () => {
  const quiet = { stage: "NDA signed", mail: [mail({ incoming: false, sent_at: "2026-12-15T02:00:00Z" })] };
  assert.equal(move(quiet).state, "documents_late");
  assert.deepEqual([move({ ...quiet, drafts: [draft({ status: "queued", template: "reminder", made_at: "2026-12-28T01:00:00Z" })] }).state], ["documents"]);
  assert.equal(move({ ...quiet, note: { text: "Called them", by: "Tom", at: "2026-12-28T01:00:00Z" } }).state, "documents");
  // An answer on its way from the desk settles their email.
  const wrote = { stage: "NDA signed", mail: [mail({})] };
  assert.equal(move(wrote).state, "reply");
  assert.notEqual(move({ ...wrote, drafts: [draft({ status: "queued", template: "write", made_at: "2026-12-28T01:00:00Z" })] }).state, "reply");
  // The Sender couldn't finish the form, and he called instead.
  const stuck = { enquiry: enquiry({ status: "Needs you" }), approachedOn: "2026-12-27" };
  assert.equal(move(stuck).state, "send_form");
  assert.notEqual(move({ ...stuck, note: { text: "Called them", by: "Tom", at: "2026-12-28T01:00:00Z" } }).state, "send_form");
});

test("a task he kept for himself stays his next move, whatever email went out since", () => {
  const sent = mail({ incoming: false, sender: "Tom", sent_at: "2026-12-27T05:00:00Z" });
  const at = { stage: "Documents in", review, mail: [sent] };
  assert.equal(move({ ...at, tasks: [task("next_step", { title: "Check on it", payload: { kind: "next_step", own: true } as never })] }).text, "Check on it");
  assert.notEqual(move({ ...at, tasks: [task("next_step", { title: "Check on it" })] }).text, "Check on it");
});
